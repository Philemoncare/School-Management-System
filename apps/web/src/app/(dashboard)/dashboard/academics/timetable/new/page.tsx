'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorState } from '@/components/ui/error-state';
import { FormActions, FormGrid } from '@/components/ui/form';
import { Input, Select } from '@/components/ui/input';
import { LoadingSpinner } from '@/components/ui/loading-state';
import { ArrowLeft, Save } from 'lucide-react';

interface NamedOption {
  id: string;
  name?: string | null;
  code?: string | null;
  isCurrent?: boolean;
  status?: string;
  isActive?: boolean;
  employeeId?: string | null;
  firstName?: string | null;
  lastName?: string | null;
}

interface RoomOption {
  id: string;
  name?: string | null;
  code?: string | null;
  status?: boolean;
}

interface PeriodOption {
  id: string;
  name?: string | null;
  startTime: string;
  endTime: string;
  isBreak?: boolean;
}

interface BellScheduleOption {
  id: string;
  academicYearId: string;
  isActive?: boolean;
  periods?: PeriodOption[];
}

interface ExistingEntry {
  id: string;
  classId: string;
  sectionId?: string | null;
  teacherId: string;
  roomId?: string | null;
  periodId?: string | null;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  status: string;
  class?: { name?: string | null } | null;
  section?: { name?: string | null } | null;
  subject?: { name?: string | null } | null;
  teacher?: { firstName?: string | null; lastName?: string | null } | null;
  room?: { name?: string | null } | null;
}

const DAYS = [
  { value: '1', label: 'Monday' },
  { value: '2', label: 'Tuesday' },
  { value: '3', label: 'Wednesday' },
  { value: '4', label: 'Thursday' },
  { value: '5', label: 'Friday' },
  { value: '6', label: 'Saturday' },
  { value: '7', label: 'Sunday' },
];

const DAY_NAMES: Record<number, string> = {
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
  7: 'Sunday',
};

function teacherName(teacher?: NamedOption | null) {
  if (!teacher) return 'Unassigned';
  return `${teacher.firstName ?? ''} ${teacher.lastName ?? ''}`.trim() || 'Unassigned';
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function timesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string) {
  return (
    (bStart <= aStart && bEnd > aStart) ||
    (bStart < aEnd && bEnd >= aEnd) ||
    (bStart >= aStart && bEnd <= aEnd)
  );
}

export default function NewTimetableEntryPage() {
  const router = useRouter();
  const { activeSchoolId } = useAuth();

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [years, setYears] = useState<NamedOption[]>([]);
  const [terms, setTerms] = useState<NamedOption[]>([]);
  const [classes, setClasses] = useState<NamedOption[]>([]);
  const [sections, setSections] = useState<NamedOption[]>([]);
  const [subjects, setSubjects] = useState<NamedOption[]>([]);
  const [classSubjectIds, setClassSubjectIds] = useState<string[] | null>(null);
  const [teachers, setTeachers] = useState<NamedOption[]>([]);
  const [rooms, setRooms] = useState<RoomOption[]>([]);
  const [bellSchedules, setBellSchedules] = useState<BellScheduleOption[]>([]);
  const [existingEntries, setExistingEntries] = useState<ExistingEntry[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [loadingSections, setLoadingSections] = useState(false);
  const [loadingTeachers, setLoadingTeachers] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  const [form, setForm] = useState({
    academicYearId: '',
    termId: '',
    classId: '',
    sectionId: '',
    subjectId: '',
    teacherId: '',
    roomId: '',
    periodId: '',
    dayOfWeek: '1',
    startTime: '08:00',
    endTime: '08:45',
  });

  const loadSetup = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [yearData, classData, subjectData, roomData, bellData] = await Promise.all([
        apiFetch('/academic-years'),
        apiFetch('/classes'),
        apiFetch('/subjects'),
        apiFetch('/timetable/rooms').catch(() => []),
        apiFetch('/timetable/bell-schedules').catch(() => []),
      ]);

      const yearList = asArray<NamedOption>(yearData);
      setYears(yearList);
      setClasses(asArray<NamedOption>(classData).filter((item) => item.isActive !== false));
      setSubjects(asArray<NamedOption>(subjectData).filter((subject) => subject.isActive !== false));
      setRooms(asArray<RoomOption>(roomData).filter((room) => room.status !== false));
      setBellSchedules(asArray<BellScheduleOption>(bellData));

      const current =
        yearList.find((year) => year.isCurrent) ??
        yearList.find((year) => year.status === 'ACTIVE') ??
        yearList[0];
      setForm((previous) => ({
        ...previous,
        academicYearId: previous.academicYearId || current?.id || '',
      }));
    } catch (err) {
      setLoadError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [reloadKey]);

  useEffect(() => {
    if (!activeSchoolId) return;
    void loadSetup();
  }, [activeSchoolId, loadSetup]);

  // Teachers are paginated; pull every page so the picker can search them all.
  useEffect(() => {
    if (!activeSchoolId) return;
    let cancelled = false;
    async function loadTeachers() {
      setLoadingTeachers(true);
      try {
        const collected: NamedOption[] = [];
        let page = 1;
        let totalPages = 1;
        do {
          const data: any = await apiFetch(`/teachers?limit=100&page=${page}`);
          collected.push(...asArray<NamedOption>(data?.items));
          totalPages = Number(data?.meta?.totalPages ?? 1) || 1;
          page += 1;
        } while (page <= totalPages && page <= 25 && !cancelled);
        if (!cancelled) {
          setTeachers(collected.filter((teacher) => teacher.status === 'ACTIVE'));
        }
      } catch {
        if (!cancelled) setTeachers([]);
      } finally {
        if (!cancelled) setLoadingTeachers(false);
      }
    }
    void loadTeachers();
    return () => {
      cancelled = true;
    };
  }, [activeSchoolId, reloadKey]);

  // Existing lessons for the year, used for the advisory clash check.
  useEffect(() => {
    if (!activeSchoolId || !form.academicYearId) {
      setExistingEntries([]);
      return;
    }
    let cancelled = false;
    apiFetch(`/timetable/entries?academicYearId=${form.academicYearId}`)
      .then((data: any) => {
        if (!cancelled) setExistingEntries(asArray<ExistingEntry>(data));
      })
      .catch(() => {
        if (!cancelled) setExistingEntries([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSchoolId, form.academicYearId, reloadKey]);

  useEffect(() => {
    setTerms([]);
    setForm((previous) => ({ ...previous, termId: '' }));
    if (!form.academicYearId) return;
    let cancelled = false;
    apiFetch(`/academic-terms/by-year/${form.academicYearId}`)
      .then((data: any) => {
        if (cancelled) return;
        const list = asArray<NamedOption>(data);
        setTerms(list);
        const active = list.find((term) => term.status === 'ACTIVE') ?? list[0];
        if (active) setForm((previous) => ({ ...previous, termId: active.id }));
      })
      .catch(() => {
        if (!cancelled) setTerms([]);
      });
    return () => {
      cancelled = true;
    };
  }, [form.academicYearId]);

  useEffect(() => {
    setSections([]);
    setForm((previous) => ({ ...previous, sectionId: '', subjectId: '' }));
    if (!form.classId) {
      setLoadingSections(false);
      return;
    }
    let cancelled = false;
    setLoadingSections(true);
    apiFetch(`/sections/by-class/${form.classId}`)
      .then((data: any) => {
        if (cancelled) return;
        setSections(asArray<NamedOption>(data).filter((section) => section.isActive !== false));
      })
      .catch(() => {
        if (!cancelled) setSections([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingSections(false);
      });
    return () => {
      cancelled = true;
    };
  }, [form.classId]);

  // Subjects the class actually runs: class-wide allocations plus the ones
  // allocated to the selected section.
  useEffect(() => {
    if (!form.classId) {
      setClassSubjectIds(null);
      return;
    }
    let cancelled = false;
    const requests: Promise<any>[] = [apiFetch(`/class-subjects/by-class/${form.classId}`)];
    if (form.sectionId) {
      requests.push(apiFetch(`/class-subjects/by-class/${form.classId}?sectionId=${form.sectionId}`));
    }
    Promise.allSettled(requests).then((results) => {
      if (cancelled) return;
      const ids = new Set<string>();
      let anyLoaded = false;
      for (const result of results) {
        if (result.status !== 'fulfilled') continue;
        anyLoaded = true;
        for (const assignment of asArray<any>(result.value)) {
          if (assignment?.subjectId) ids.add(assignment.subjectId);
        }
      }
      setClassSubjectIds(anyLoaded ? Array.from(ids) : null);
    });
    return () => {
      cancelled = true;
    };
  }, [form.classId, form.sectionId]);

  const availableSubjects = useMemo(() => {
    if (classSubjectIds && classSubjectIds.length) {
      return subjects.filter((subject) => classSubjectIds.includes(subject.id));
    }
    return subjects;
  }, [subjects, classSubjectIds]);

  const teacherOptions = useMemo(
    () =>
      teachers.map((teacher) => ({
        value: teacher.id,
        label: teacherName(teacher),
        description: teacher.employeeId ?? undefined,
      })),
    [teachers],
  );

  const periods = useMemo(
    () =>
      bellSchedules
        .filter(
          (schedule) =>
            schedule.academicYearId === form.academicYearId && schedule.isActive !== false,
        )
        .flatMap((schedule) => schedule.periods ?? [])
        .filter((period) => !period.isBreak)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [bellSchedules, form.academicYearId],
  );

  const clashes = useMemo(() => {
    if (!form.startTime || !form.endTime) return [];
    const found: string[] = [];
    for (const entry of existingEntries) {
      if (entry.status === 'CANCELLED' || entry.status === 'REPLACED') continue;
      if (Number(entry.dayOfWeek) !== Number(form.dayOfWeek)) continue;
      const samePeriod = Boolean(form.periodId && entry.periodId && form.periodId === entry.periodId);
      if (!samePeriod && !timesOverlap(form.startTime, form.endTime, entry.startTime, entry.endTime)) {
        continue;
      }
      const when = `${DAY_NAMES[Number(entry.dayOfWeek)]} ${entry.startTime}–${entry.endTime}`;
      if (form.teacherId && entry.teacherId === form.teacherId) {
        found.push(
          `${teacherName(entry.teacher as NamedOption)} already teaches ${
            entry.subject?.name ?? 'a lesson'
          } to ${entry.class?.name ?? 'a class'} on ${when}.`,
        );
      } else if (
        form.classId &&
        entry.classId === form.classId &&
        (entry.sectionId ?? null) === (form.sectionId || null)
      ) {
        found.push(
          `${entry.class?.name ?? 'This class'}${
            entry.section?.name ? ` ${entry.section.name}` : ''
          } already has ${entry.subject?.name ?? 'a lesson'} on ${when}.`,
        );
      } else if (form.roomId && entry.roomId === form.roomId) {
        found.push(
          `${entry.room?.name ?? 'This room'} is already used by ${
            entry.class?.name ?? 'a class'
          } for ${entry.subject?.name ?? 'a lesson'} on ${when}.`,
        );
      }
    }
    return found;
  }, [existingEntries, form]);

  function pickPeriod(periodId: string) {
    const period = periods.find((item) => item.id === periodId);
    setForm((current) => ({
      ...current,
      periodId,
      ...(period ? { startTime: period.startTime, endTime: period.endTime } : {}),
    }));
  }

  function validate() {
    const errors: Record<string, string> = {};
    if (!form.academicYearId) errors.academicYearId = 'Select an academic year.';
    if (!form.classId) errors.classId = 'Select a class.';
    if (!form.subjectId) errors.subjectId = 'Select a subject.';
    if (!form.teacherId) errors.teacherId = 'Select a teacher.';
    if (!form.startTime) errors.startTime = 'Start time is required.';
    if (!form.endTime) errors.endTime = 'End time is required.';
    if (form.startTime && form.endTime && form.endTime <= form.startTime) {
      errors.endTime = 'End time must be after the start time.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError('');
    if (!validate()) {
      showFeedback('WARNING', 'Please complete the required fields.');
      return;
    }

    setSaving(true);
    try {
      await apiFetch('/timetable/entries', {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: form.academicYearId,
          termId: form.termId || undefined,
          classId: form.classId,
          sectionId: form.sectionId || undefined,
          subjectId: form.subjectId,
          teacherId: form.teacherId,
          roomId: form.roomId || undefined,
          periodId: form.periodId || undefined,
          dayOfWeek: Number(form.dayOfWeek),
          startTime: form.startTime,
          endTime: form.endTime,
        }),
      });
      showFeedback('SUCCESS', 'Timetable entry created.');
      router.push('/dashboard/academics/timetable');
    } catch (err) {
      const message = ApiError.getStandardErrorMessage(err);
      setError(message);
      showFeedback('ERROR', message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academics"
        title="New timetable entry"
        description="Schedule one class period with its subject, teacher and room."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => router.push('/dashboard/academics/timetable')}
            leftIcon={<ArrowLeft className="h-4 w-4" />}
          >
            Back to timetable
          </Button>
        }
      />

      {loadError ? (
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="Timetable setup could not be loaded"
            description={loadError}
            action={
              <Button variant="outline" size="sm" onClick={() => setReloadKey((key) => key + 1)}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : loading ? (
        <Card className="p-4 sm:p-6">
          <LoadingSpinner label="Loading timetable setup…" />
        </Card>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-6" noValidate>
          {error ? (
            <Alert type="error" title="The lesson could not be saved">
              {error}
            </Alert>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Term and day</CardTitle>
              <CardDescription>
                Pick the academic year, the term the lesson belongs to and when it runs.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <FormGrid>
                <Select
                  label="Academic year *"
                    value={form.academicYearId}
                    error={fieldErrors.academicYearId}
                    placeholder="Select academic year"
                    options={years.map((year) => ({
                      value: year.id,
                      label: `${year.name ?? 'Year'}${year.isCurrent ? ' (current)' : ''}`,
                    }))}
                    onChange={(event) =>
                      setForm((previous) => ({
                        ...previous,
                        academicYearId: event.target.value,
                        periodId: '',
                      }))
                    }
                  />
                  <Select
                    label="Term"
                    value={form.termId}
                    placeholder={terms.length ? 'Select term' : 'No terms for this year'}
                    disabled={!terms.length}
                    options={terms.map((term) => ({ value: term.id, label: term.name ?? 'Term' }))}
                    onChange={(event) => setForm({ ...form, termId: event.target.value })}
                  />
                  <Select
                    label="Day of week *"
                    value={form.dayOfWeek}
                    options={DAYS}
                    onChange={(event) => setForm({ ...form, dayOfWeek: event.target.value })}
                  />
                  <Select
                    label="Bell period"
                    value={form.periodId}
                    options={[
                      { value: '', label: periods.length ? 'Custom time' : 'No bell schedule' },
                      ...periods.map((period) => ({
                        value: period.id,
                        label: `${period.name ?? 'Period'} (${period.startTime}–${period.endTime})`,
                      })),
                    ]}
                    helperText="Choosing a period fills in its start and end time."
                    onChange={(event) => pickPeriod(event.target.value)}
                  />
                  <Input
                    label="Start time *"
                    type="time"
                    required
                    value={form.startTime}
                    error={fieldErrors.startTime}
                    onChange={(event) => setForm({ ...form, startTime: event.target.value })}
                  />
                  <Input
                    label="End time *"
                    type="time"
                    required
                    value={form.endTime}
                    error={fieldErrors.endTime}
                    onChange={(event) => setForm({ ...form, endTime: event.target.value })}
                  />
                </FormGrid>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Class and subject</CardTitle>
              <CardDescription>
                Sections and subjects are limited to what the selected class actually runs.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <FormGrid>
                <Select
                  label="Class *"
                    value={form.classId}
                    error={fieldErrors.classId}
                    placeholder="Select class"
                    options={classes.map((clazz) => ({
                      value: clazz.id,
                      label: clazz.name ?? 'Class',
                      description: clazz.code ?? undefined,
                    }))}
                    onChange={(event) => setForm({ ...form, classId: event.target.value })}
                  />
                  <Select
                    label="Section"
                    value={form.sectionId}
                    loading={loadingSections}
                    placeholder={
                      !form.classId
                        ? 'Select a class first'
                        : sections.length
                          ? 'Whole class'
                          : 'No active sections'
                    }
                    disabled={!form.classId || sections.length === 0}
                    options={[
                      { value: '', label: 'Whole class' },
                      ...sections.map((section) => ({
                        value: section.id,
                        label: section.name ?? 'Section',
                        description: section.code ?? undefined,
                      })),
                    ]}
                    onChange={(event) => setForm({ ...form, sectionId: event.target.value })}
                  />
                  <Select
                    label="Subject *"
                    value={form.subjectId}
                    error={fieldErrors.subjectId}
                    searchable={availableSubjects.length > 10}
                    placeholder={
                      !form.classId
                        ? 'Select a class first'
                        : availableSubjects.length
                          ? 'Select subject'
                          : 'No subjects for this class'
                    }
                    disabled={!form.classId || availableSubjects.length === 0}
                    options={availableSubjects.map((subject) => ({
                      value: subject.id,
                      label: subject.name ?? 'Subject',
                      description: subject.code ?? undefined,
                    }))}
                    helperText={
                      form.classId && classSubjectIds && classSubjectIds.length === 0
                        ? 'This class has no subject allocations yet — showing every active subject.'
                        : undefined
                    }
                    onChange={(event) => setForm({ ...form, subjectId: event.target.value })}
                  />
                  <Select
                    label="Teacher *"
                    value={form.teacherId}
                    error={fieldErrors.teacherId}
                    searchable
                    loading={loadingTeachers}
                    placeholder="Select teacher"
                    options={teacherOptions}
                    emptyMessage="No active teachers registered yet."
                    onChange={(event) => setForm({ ...form, teacherId: event.target.value })}
                  />
                  <Select
                    label="Room"
                    value={form.roomId}
                    placeholder={rooms.length ? 'No room assigned' : 'No rooms registered'}
                    disabled={rooms.length === 0}
                    options={[
                      { value: '', label: 'No room assigned' },
                      ...rooms.map((room) => ({
                        value: room.id,
                        label: room.name ?? 'Room',
                        description: room.code ?? undefined,
                      })),
                    ]}
                    helperText="Optional. Manage rooms under Timetable → Room registry."
                    onChange={(event) => setForm({ ...form, roomId: event.target.value })}
                  />
                </FormGrid>
            </CardContent>
          </Card>

          {clashes.length > 0 ? (
            <Alert type="warning" title="Possible clash">
              <ul className="list-disc space-y-1 pl-4">
                {clashes.map((message, index) => (
                  <li key={index}>{message}</li>
                ))}
              </ul>
              <p className="mt-2 text-xs">
                Checked against the {existingEntries.length} lesson
                {existingEntries.length === 1 ? '' : 's'} stored for this academic year. The server performs
                the authoritative check.
              </p>
            </Alert>
          ) : null}

          <FormActions>
            <Button
              type="button"
              variant="outline"
              onClick={() => router.push('/dashboard/academics/timetable')}
            >
              Cancel
            </Button>
            <Button type="submit" size="lg" isLoading={saving} leftIcon={<Save className="h-4 w-4" />}>
              Save entry
            </Button>
          </FormActions>
        </form>
      )}
    </div>
  );
}
