'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Modal } from '@/components/ui/modal';
import { FilterBar } from '@/components/ui/filter-bar';
import { SearchField } from '@/components/ui/search-field';
import { Pagination } from '@/components/ui/pagination';
import { StatusBadge } from '@/components/ui/badge';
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
import { Alert } from '@/components/ui/alert';
import { MapPin, PencilLine, Plus, RefreshCw, Users } from 'lucide-react';

interface Room {
  id: string;
  name: string;
  code: string;
  type: string;
  capacity: number;
  building?: string | null;
  floor?: string | null;
  location?: string | null;
  status: boolean;
}

/** Mirrors the `RoomType` enum in the Prisma schema. */
const ROOM_TYPES = [
  { value: 'CLASSROOM', label: 'Classroom' },
  { value: 'LABORATORY', label: 'Laboratory' },
  { value: 'COMPUTER_LAB', label: 'Computer lab' },
  { value: 'LIBRARY', label: 'Library' },
  { value: 'HALL', label: 'Hall' },
  { value: 'AUDITORIUM', label: 'Auditorium' },
  { value: 'SPORTS_FACILITY', label: 'Sports facility' },
  { value: 'EXAMINATION_ROOM', label: 'Examination room' },
  { value: 'MEETING_ROOM', label: 'Meeting room' },
  { value: 'OTHER', label: 'Other' },
];

const ROOM_TYPE_FILTERS = [{ value: 'ALL', label: 'All room types' }, ...ROOM_TYPES];

const STATUS_FILTERS = [
  { value: 'ALL', label: 'All rooms' },
  { value: 'ACTIVE', label: 'Available only' },
  { value: 'INACTIVE', label: 'Unavailable only' },
];

function roomTypeLabel(type: string) {
  return ROOM_TYPES.find((option) => option.value === type)?.label ?? type;
}

export default function RoomManagementPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManage = roles.some((role) => ['SCHOOL_ADMIN', 'TIMETABLE_OFFICER'].includes(role));

  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [editing, setEditing] = useState<Room | 'new' | null>(null);

  const loadRooms = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch('/timetable/rooms');
      setRooms(Array.isArray(data) ? (data as Room[]) : []);
    } catch (err) {
      setRooms([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRooms();
  }, [loadRooms]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rooms.filter((room) => {
      if (typeFilter !== 'ALL' && room.type !== typeFilter) return false;
      if (statusFilter === 'ACTIVE' && !room.status) return false;
      if (statusFilter === 'INACTIVE' && room.status) return false;
      if (!needle) return true;
      return (
        room.name.toLowerCase().includes(needle) ||
        room.code.toLowerCase().includes(needle) ||
        (room.building ?? '').toLowerCase().includes(needle) ||
        (room.floor ?? '').toLowerCase().includes(needle) ||
        (room.location ?? '').toLowerCase().includes(needle)
      );
    });
  }, [rooms, search, typeFilter, statusFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, typeFilter, statusFilter]);

  const paged = useMemo(
    () => visible.slice((page - 1) * pageSize, page * pageSize),
    [visible, page, pageSize],
  );

  const activeFilters =
    (search.trim() ? 1 : 0) + (typeFilter !== 'ALL' ? 1 : 0) + (statusFilter !== 'ALL' ? 1 : 0);

  function resetFilters() {
    setSearch('');
    setTypeFilter('ALL');
    setStatusFilter('ALL');
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academics"
        title="Rooms"
        description="Physical classrooms, laboratories and specialised facilities available for timetables and examinations."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadRooms()}
              isLoading={loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            {canManage && (
              <Button size="sm" onClick={() => setEditing('new')} leftIcon={<Plus className="h-4 w-4" />}>
                Add room
              </Button>
            )}
          </>
        }
      />

      <FilterBar activeCount={activeFilters} onReset={resetFilters}>
        <SearchField
          value={search}
          onValueChange={setSearch}
          placeholder="Search by room name, code, building or floor"
          aria-label="Search rooms"
          containerClassName="sm:w-80"
        />
        <Select
          label="Room type"
          value={typeFilter}
          onChange={(event) => setTypeFilter(event.target.value)}
          options={ROOM_TYPE_FILTERS}
          className="sm:w-52"
        />
        <Select
          label="Availability"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          options={STATUS_FILTERS}
          className="sm:w-48"
        />
      </FilterBar>

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <SkeletonTable rows={6} />
          ) : error ? (
            <ErrorState
              title="Could not load rooms"
              description={error}
              action={
                <Button variant="outline" size="sm" onClick={() => void loadRooms()}>
                  Try again
                </Button>
              }
            />
          ) : (
            <TableContainer className="rounded-none border-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Room</TableHead>
                    <TableHead>Code</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Capacity</TableHead>
                    <TableHead>Location</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead align="right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.length === 0 ? (
                    <TableEmptyRow colSpan={7}>
                      {rooms.length === 0 ? (
                        <EmptyState
                          icon={<MapPin className="h-6 w-6" />}
                          title="No rooms in the registry"
                          description="Add classrooms and facilities so timetables and examinations can be scheduled."
                          actionButton={
                            canManage ? (
                              <Button
                                size="sm"
                                onClick={() => setEditing('new')}
                                leftIcon={<Plus className="h-4 w-4" />}
                              >
                                Add the first room
                              </Button>
                            ) : undefined
                          }
                        />
                      ) : (
                        <EmptyState
                          title="No rooms match these filters"
                          description="Change the search text, room type or availability filter."
                          actionButton={
                            <Button variant="outline" size="sm" onClick={resetFilters}>
                              Clear filters
                            </Button>
                          }
                        />
                      )}
                    </TableEmptyRow>
                  ) : (
                    paged.map((room) => (
                      <TableRow key={room.id}>
                        <TableCell className="max-w-xs">
                          <p className="font-medium text-foreground">{room.name}</p>
                          {room.location && (
                            <p className="line-clamp-1 text-xs text-muted-foreground">
                              {room.location}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {room.code}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {roomTypeLabel(room.type)}
                        </TableCell>
                        <TableCell>
                          <span className="inline-flex items-center gap-1.5 text-sm text-foreground">
                            <Users className="h-4 w-4 text-muted-foreground" />
                            {room.capacity}
                          </span>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {[room.building, room.floor].filter(Boolean).join(' · ') || '—'}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={room.status ? 'ACTIVE' : 'INACTIVE'} />
                        </TableCell>
                        <TableCell align="right">
                          {canManage ? (
                            <Button
                              variant="outline"
                              size="xs"
                              onClick={() => setEditing(room)}
                              leftIcon={<PencilLine className="h-3.5 w-3.5" />}
                            >
                              Edit
                            </Button>
                          ) : (
                            <span className="text-sm text-muted-foreground">—</span>
                          )}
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

      {!loading && !error && visible.length > 0 && (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={visible.length}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      )}

      {editing && (
        <RoomModal
          room={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(isNew) => {
            setEditing(null);
            showFeedback('SUCCESS', isNew ? 'Room added.' : 'Room updated.');
            void loadRooms();
          }}
        />
      )}
    </div>
  );
}

function RoomModal({
  room,
  onClose,
  onSaved,
}: {
  room: Room | null;
  onClose: () => void;
  onSaved: (isNew: boolean) => void;
}) {
  const isNew = !room;
  const [form, setForm] = useState({
    name: room?.name ?? '',
    code: room?.code ?? '',
    type: room?.type ?? 'CLASSROOM',
    capacity: room?.capacity ? String(room.capacity) : '30',
    building: room?.building ?? '',
    floor: room?.floor ?? '',
    location: room?.location ?? '',
    status: room?.status ?? true,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.name.trim() || !form.code.trim()) {
      setError('Room name and code are required.');
      return;
    }
    const capacity = Number(form.capacity);
    if (!Number.isInteger(capacity) || capacity < 1) {
      setError('Capacity must be a whole number of at least 1.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: form.name.trim(),
        code: form.code.trim(),
        type: form.type,
        capacity,
        building: form.building.trim(),
        floor: form.floor.trim(),
        location: form.location.trim(),
        // `status` is not part of the create contract, so it is only sent when
        // editing an existing room.
        ...(isNew ? {} : { status: form.status }),
      };
      await apiFetch(isNew ? '/timetable/rooms' : `/timetable/rooms/${room!.id}`, {
        method: isNew ? 'POST' : 'PATCH',
        body: JSON.stringify(payload),
      });
      onSaved(isNew);
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={saving ? () => undefined : onClose}
      title={isNew ? 'Add room' : `Edit ${room!.name}`}
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="room-form" isLoading={saving}>
            {isNew ? 'Add room' : 'Save changes'}
          </Button>
        </>
      }
    >
      <form id="room-form" onSubmit={submit} className="space-y-4">
        {error && <Alert type="error">{error}</Alert>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Room name"
            required
            placeholder="JHS 1A"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <Input
            label="Room code"
            required
            placeholder="JHS1A"
            value={form.code}
            onChange={(event) => setForm({ ...form, code: event.target.value })}
          />
          <Select
            label="Room type"
            value={form.type}
            options={ROOM_TYPES}
            onChange={(event) => setForm({ ...form, type: event.target.value })}
          />
          <Input
            label="Capacity"
            type="number"
            min={1}
            step={1}
            required
            value={form.capacity}
            onChange={(event) => setForm({ ...form, capacity: event.target.value })}
          />
          <Input
            label="Building"
            value={form.building}
            onChange={(event) => setForm({ ...form, building: event.target.value })}
          />
          <Input
            label="Floor"
            value={form.floor}
            onChange={(event) => setForm({ ...form, floor: event.target.value })}
          />
        </div>
        <Textarea
          label="Location notes"
          rows={2}
          placeholder="West wing, next to the library"
          value={form.location}
          onChange={(event) => setForm({ ...form, location: event.target.value })}
        />
        {!isNew && (
          <Select
            label="Availability"
            value={form.status ? 'ACTIVE' : 'INACTIVE'}
            options={[
              { value: 'ACTIVE', label: 'Available for scheduling' },
              { value: 'INACTIVE', label: 'Unavailable for scheduling' },
            ]}
            helperText="Unavailable rooms stay in the registry but cannot be booked."
            onChange={(event) => setForm({ ...form, status: event.target.value === 'ACTIVE' })}
          />
        )}
      </form>
    </Modal>
  );
}
