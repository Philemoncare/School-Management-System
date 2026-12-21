'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { Input, Select } from '@/components/ui/input';
import { DateField } from '@/components/ui/date-field';
import { Textarea } from '@/components/ui/textarea';
import { Modal } from '@/components/ui/modal';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { StatusBadge, humanizeStatus } from '@/components/ui/badge';
import { SkeletonTable } from '@/components/ui/loading-state';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { Alert } from '@/components/ui/alert';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { StudentPicker } from '@/components/front-office/student-picker';
import {
  Bus,
  CheckCheck,
  Fuel,
  MapPin,
  Navigation,
  PencilLine,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Users,
  Wrench,
} from 'lucide-react';

type TabType =
  | 'overview'
  | 'vehicles'
  | 'drivers'
  | 'routes'
  | 'assignments'
  | 'trips'
  | 'maintenance'
  | 'fuel';

const TABS: Array<{ id: TabType; label: string; icon: React.ReactNode }> = [
  { id: 'overview', label: 'Overview', icon: <Navigation className="h-4 w-4" /> },
  { id: 'vehicles', label: 'Vehicles', icon: <Bus className="h-4 w-4" /> },
  { id: 'drivers', label: 'Drivers', icon: <ShieldCheck className="h-4 w-4" /> },
  { id: 'routes', label: 'Routes', icon: <MapPin className="h-4 w-4" /> },
  { id: 'assignments', label: 'Assignments', icon: <Users className="h-4 w-4" /> },
  { id: 'trips', label: 'Trips', icon: <Navigation className="h-4 w-4" /> },
  { id: 'maintenance', label: 'Maintenance', icon: <Wrench className="h-4 w-4" /> },
  { id: 'fuel', label: 'Fuel', icon: <Fuel className="h-4 w-4" /> },
];

const VEHICLE_STATUSES = [
  'AVAILABLE',
  'ASSIGNED',
  'IN_SERVICE',
  'ON_TRIP',
  'MAINTENANCE',
  'OUT_OF_SERVICE',
  'RETIRED',
];
const DRIVER_STATUSES = ['ACTIVE', 'INACTIVE', 'SUSPENDED', 'ON_LEAVE', 'TERMINATED'];
const ROUTE_STATUSES = ['DRAFT', 'ACTIVE', 'INACTIVE', 'ARCHIVED'];
const ASSIGNMENT_STATUSES = ['PENDING', 'ACTIVE', 'SUSPENDED', 'ENDED', 'CANCELLED'];
const TRIP_STATUSES = ['SCHEDULED', 'BOARDING', 'IN_PROGRESS', 'COMPLETED', 'DELAYED', 'CANCELLED', 'EMERGENCY'];
const MAINTENANCE_STATUSES = ['DRAFT', 'REPORTED', 'SCHEDULED', 'ACTIVE', 'COMPLETED', 'CANCELLED'];

/** Trip statuses the API will accept a start request for. */
const STARTABLE_TRIP_STATUSES = ['SCHEDULED', 'BOARDING', 'DELAYED'];
/** Trip statuses the API will accept a completion request for. */
const COMPLETABLE_TRIP_STATUSES = ['IN_PROGRESS', 'BOARDING', 'DELAYED'];
/** Maintenance statuses that can still be closed out. */
const OPEN_MAINTENANCE_STATUSES = ['DRAFT', 'REPORTED', 'SCHEDULED', 'ACTIVE'];

const STATUS_FILTERS: Partial<Record<TabType, string[]>> = {
  vehicles: VEHICLE_STATUSES,
  drivers: DRIVER_STATUSES,
  routes: ROUTE_STATUSES,
  assignments: ASSIGNMENT_STATUSES,
  trips: TRIP_STATUSES,
  maintenance: MAINTENANCE_STATUSES,
};

/** Tabs whose records can be narrowed to a single vehicle. */
const VEHICLE_FILTER_TABS: TabType[] = ['trips', 'maintenance', 'fuel'];

const DIRECTIONS = [
  { value: 'ROUND_TRIP', label: 'Round trip' },
  { value: 'PICKUP', label: 'Pickup only' },
  { value: 'DROP_OFF', label: 'Drop-off only' },
];

const MAINTENANCE_TYPES = [
  'Scheduled service',
  'Oil change',
  'Brake service',
  'Tyre replacement',
  'Engine repair',
  'Bodywork',
  'Inspection',
  'Other',
];

interface StaffRef {
  id?: string;
  firstName?: string | null;
  lastName?: string | null;
  employeeId?: string | null;
}

interface StaffMember {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  employeeId?: string | null;
}

interface Vehicle {
  id: string;
  registrationNumber: string;
  make?: string | null;
  model?: string | null;
  year?: number | null;
  type?: string | null;
  seatingCapacity: number;
  status: string;
  currentMileage?: number | null;
  insuranceNumber?: string | null;
  insuranceExpiry?: string | null;
  notes?: string | null;
  driverAssignments?: Array<{
    id: string;
    isPrimary?: boolean;
    driver?: { id: string; staff?: StaffRef | null } | null;
  }>;
}

interface Driver {
  id: string;
  staffId?: string;
  licenseNumber: string;
  licenseClass: string;
  licenseExpiry: string;
  status: string;
  notes?: string | null;
  staff?: StaffRef | null;
  vehicleAssignments?: Array<{
    id: string;
    isPrimary?: boolean;
    vehicle?: { id: string; registrationNumber?: string | null } | null;
  }>;
}

interface RouteStop {
  id: string;
  name: string;
  address?: string | null;
  sequence: number;
  estimatedArrivalTime?: string | null;
}

interface RouteRecord {
  id: string;
  name: string;
  code?: string | null;
  description?: string | null;
  direction?: string | null;
  estimatedDuration?: number | null;
  estimatedDistance?: number | null;
  status: string;
  stops?: RouteStop[];
  _count?: { assignments?: number };
}

interface Assignment {
  id: string;
  studentId: string;
  routeId: string;
  status: string;
  effectiveDate?: string | null;
  endDate?: string | null;
  feeAmount?: string | number | null;
  currency?: string | null;
  student?: { id: string; firstName?: string | null; lastName?: string | null; studentNumber?: string | null } | null;
  route?: { id: string; name?: string | null } | null;
  pickupStop?: { id: string; name?: string | null } | null;
  dropoffStop?: { id: string; name?: string | null } | null;
}

interface Trip {
  id: string;
  routeId: string;
  vehicleId: string;
  driverId: string;
  date: string;
  status: string;
  actualStartTime?: string | null;
  actualEndTime?: string | null;
  route?: { id: string; name?: string | null } | null;
  vehicle?: { id: string; registrationNumber?: string | null } | null;
  driver?: { id: string; staff?: StaffRef | null } | null;
}

interface MaintenanceRecord {
  id: string;
  vehicleId: string;
  type: string;
  description?: string | null;
  scheduledDate?: string | null;
  completedDate?: string | null;
  cost?: string | number | null;
  provider?: string | null;
  mileage?: number | null;
  status: string;
  notes?: string | null;
  currency?: string | null;
  vehicle?: { id: string; registrationNumber?: string | null } | null;
}

interface FuelRecord {
  id: string;
  vehicleId: string;
  date: string;
  fuelType: string;
  quantity: string | number;
  unitPrice: string | number;
  totalCost: string | number;
  mileage?: number | null;
  supplier?: string | null;
  currency?: string | null;
  vehicle?: { id: string; registrationNumber?: string | null } | null;
}

interface DashboardMetrics {
  activeVehicles?: number;
  availableVehicles?: number;
  maintenanceVehicles?: number;
  activeDrivers?: number;
  activeRoutes?: number;
  studentsAssigned?: number;
  totalTripsToday?: number;
  tripsInProgress?: number;
  delayedTrips?: number;
  maintenanceDue?: number;
}

interface PendingAction {
  id: string;
  title: string;
  description: string;
  confirmLabel: string;
  variant?: 'primary' | 'danger';
  successMessage: string;
  action: () => Promise<unknown>;
}

/** Accepts both a bare array and a `{ items }` envelope. */
function toArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (value && typeof value === 'object') {
    const items = (value as { items?: unknown }).items;
    if (Array.isArray(items)) return items as T[];
  }
  return [];
}

/**
 * Money is always formatted from the record's own `currency` when the API
 * returns one, otherwise from the school's configured currency. When neither is
 * known the amount is shown plainly - never with an invented symbol.
 */
function money(value: unknown, currency?: string | null) {
  if (value === null || value === undefined || value === '') return '-';
  const amount = Number(value);
  const safe = Number.isFinite(amount) ? amount : 0;
  const code = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
  if (/^[A-Z]{3}$/.test(code)) {
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: code }).format(safe);
    } catch {
      // Unknown ISO code - fall through to a plain amount.
    }
  }
  return safe.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDate(value: unknown) {
  if (!value) return '-';
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatTime(value: unknown) {
  if (!value) return '-';
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatNumber(value: unknown, suffix = '') {
  if (value === null || value === undefined || value === '') return '-';
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '-';
  return `${amount.toLocaleString(undefined, { maximumFractionDigits: 2 })}${suffix}`;
}

function staffName(staff?: StaffRef | null) {
  const name = `${staff?.firstName ?? ''} ${staff?.lastName ?? ''}`.trim();
  return name || '-';
}

function isoDate(value: unknown) {
  if (!value) return '';
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function matchesSearch(needle: string, ...values: unknown[]) {
  if (!needle) return true;
  return values
    .map((value) => (value === null || value === undefined ? '' : String(value)))
    .join(' ')
    .toLowerCase()
    .includes(needle);
}

function currencyHint(currency: string | null) {
  return currency ? `Amount in ${currency}.` : 'Amount in the school currency.';
}

export default function TransportManagementPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManage = roles.some((role) => ['TRANSPORT_OFFICER', 'SCHOOL_ADMIN'].includes(role));

  const [activeTab, setActiveTab] = useState<TabType>('overview');

  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [recentTrips, setRecentTrips] = useState<Trip[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [staffError, setStaffError] = useState('');
  const [routes, setRoutes] = useState<RouteRecord[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [maintenance, setMaintenance] = useState<MaintenanceRecord[]>([]);
  const [fuelRecords, setFuelRecords] = useState<FuelRecord[]>([]);
  const [schoolCurrency, setSchoolCurrency] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [vehicleFilter, setVehicleFilter] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const loadedTab = useRef<TabType | null>(null);

  const [vehicleModal, setVehicleModal] = useState<Vehicle | 'new' | null>(null);
  const [driverModal, setDriverModal] = useState<Driver | 'new' | null>(null);
  const [routeModal, setRouteModal] = useState<RouteRecord | 'new' | null>(null);
  const [stopsModal, setStopsModal] = useState<RouteRecord | null>(null);
  const [assignmentModal, setAssignmentModal] = useState(false);
  const [tripModal, setTripModal] = useState(false);
  const [maintenanceModal, setMaintenanceModal] = useState(false);
  const [fuelModal, setFuelModal] = useState(false);
  const [pending, setPending] = useState<PendingAction | null>(null);

  const reload = useCallback(() => setReloadKey((key) => key + 1), []);

  const load = useCallback(async () => {
    const silent = loadedTab.current === activeTab;
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError('');

    try {
      if (activeTab === 'overview') {
        // The dashboard payload returns the driver row without its staff record,
        // so the driver roster is fetched alongside it to resolve names.
        const [data, driverData] = await Promise.all([
          apiFetch('/transport/dashboard'),
          apiFetch('/transport/drivers').catch(() => []),
        ]);
        setMetrics(data?.metrics ?? null);
        setRecentTrips(toArray<Trip>(data?.recentTrips));
        setDrivers(toArray<Driver>(driverData));
      } else if (activeTab === 'vehicles') {
        setVehicles(toArray<Vehicle>(await apiFetch('/transport/vehicles')));
      } else if (activeTab === 'drivers') {
        const [driverData, staffResult] = await Promise.all([
          apiFetch('/transport/drivers'),
          apiFetch('/staff?limit=100')
            .then((value) => ({ ok: true as const, value }))
            .catch((err) => ({ ok: false as const, err })),
        ]);
        setDrivers(toArray<Driver>(driverData));
        if (staffResult.ok) {
          setStaff(toArray<StaffMember>(staffResult.value));
          setStaffError('');
        } else {
          setStaff([]);
          setStaffError(ApiError.getStandardErrorMessage((staffResult as { ok: false; err: any }).err));
        }
      } else if (activeTab === 'routes') {
        setRoutes(toArray<RouteRecord>(await apiFetch('/transport/routes')));
      } else if (activeTab === 'assignments') {
        const [assignmentData, routeData] = await Promise.all([
          apiFetch('/transport/assignments'),
          apiFetch('/transport/routes'),
        ]);
        setAssignments(toArray<Assignment>(assignmentData));
        setRoutes(toArray<RouteRecord>(routeData));
      } else if (activeTab === 'trips') {
        const [tripData, routeData, vehicleData, driverData] = await Promise.all([
          apiFetch('/transport/trips'),
          apiFetch('/transport/routes'),
          apiFetch('/transport/vehicles'),
          apiFetch('/transport/drivers'),
        ]);
        setTrips(toArray<Trip>(tripData));
        setRoutes(toArray<RouteRecord>(routeData));
        setVehicles(toArray<Vehicle>(vehicleData));
        setDrivers(toArray<Driver>(driverData));
      } else if (activeTab === 'maintenance') {
        const [maintenanceData, vehicleData] = await Promise.all([
          apiFetch('/transport/maintenance'),
          apiFetch('/transport/vehicles'),
        ]);
        setMaintenance(toArray<MaintenanceRecord>(maintenanceData));
        setVehicles(toArray<Vehicle>(vehicleData));
      } else {
        const [fuelData, vehicleData] = await Promise.all([
          apiFetch('/transport/fuel'),
          apiFetch('/transport/vehicles'),
        ]);
        setFuelRecords(toArray<FuelRecord>(fuelData));
        setVehicles(toArray<Vehicle>(vehicleData));
      }
      loadedTab.current = activeTab;
    } catch (err) {
      loadedTab.current = null;
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [activeTab]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  useEffect(() => {
    setStatusFilter('');
    setVehicleFilter('');
  }, [activeTab]);

  useEffect(() => {
    let cancelled = false;
    apiFetch('/schools/me')
      .then((school) => {
        if (cancelled) return;
        const code = typeof school?.currency === 'string' ? school.currency.trim() : '';
        setSchoolCurrency(code || null);
      })
      .catch(() => {
        if (!cancelled) setSchoolCurrency(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSchoolId]);

  const runAction = useCallback(async (id: string, action: () => Promise<unknown>, successMessage: string) => {
    setBusyId(id);
    try {
      await action();
      showFeedback('SUCCESS', successMessage);
      setReloadKey((key) => key + 1);
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  }, []);

  async function confirmPending() {
    if (!pending) return;
    const current = pending;
    await runAction(current.id, current.action, current.successMessage);
    setPending(null);
  }

  const statusOptions = STATUS_FILTERS[activeTab];
  const showVehicleFilter = VEHICLE_FILTER_TABS.includes(activeTab);
  const activeFilterCount = [statusFilter, vehicleFilter].filter(Boolean).length;

  const filteredVehicles = useMemo(
    () =>
      vehicles.filter(
        (vehicle) =>
          (!statusFilter || vehicle.status === statusFilter) &&
          matchesSearch('', vehicle.registrationNumber),
      ),
    [vehicles, statusFilter],
  );

  const filteredDrivers = useMemo(
    () => drivers.filter((driver) => !statusFilter || driver.status === statusFilter),
    [drivers, statusFilter],
  );

  const filteredRoutes = useMemo(
    () => routes.filter((route) => !statusFilter || route.status === statusFilter),
    [routes, statusFilter],
  );

  const filteredAssignments = useMemo(
    () => assignments.filter((assignment) => !statusFilter || assignment.status === statusFilter),
    [assignments, statusFilter],
  );

  const filteredTrips = useMemo(
    () =>
      trips.filter(
        (trip) =>
          (!statusFilter || trip.status === statusFilter) && (!vehicleFilter || trip.vehicleId === vehicleFilter),
      ),
    [trips, statusFilter, vehicleFilter],
  );

  const filteredMaintenance = useMemo(
    () =>
      maintenance.filter(
        (record) =>
          (!statusFilter || record.status === statusFilter) && (!vehicleFilter || record.vehicleId === vehicleFilter),
      ),
    [maintenance, statusFilter, vehicleFilter],
  );

  const filteredFuel = useMemo(
    () => fuelRecords.filter((record) => !vehicleFilter || record.vehicleId === vehicleFilter),
    [fuelRecords, vehicleFilter],
  );

  const fuelTotal = useMemo(
    () => filteredFuel.reduce((total, record) => total + (Number(record.totalCost) || 0), 0),
    [filteredFuel],
  );

  const driverNameById = useMemo(() => {
    const map = new Map<string, string>();
    drivers.forEach((driver) => map.set(driver.id, staffName(driver.staff)));
    return map;
  }, [drivers]);

  const primaryAction = (() => {
    if (!canManage) return null;
    if (activeTab === 'vehicles') {
      return (
        <Button size="sm" onClick={() => setVehicleModal('new')} leftIcon={<Plus className="h-4 w-4" />}>
          Register vehicle
        </Button>
      );
    }
    if (activeTab === 'drivers') {
      return (
        <Button size="sm" onClick={() => setDriverModal('new')} leftIcon={<Plus className="h-4 w-4" />}>
          Add driver
        </Button>
      );
    }
    if (activeTab === 'routes') {
      return (
        <Button size="sm" onClick={() => setRouteModal('new')} leftIcon={<Plus className="h-4 w-4" />}>
          New route
        </Button>
      );
    }
    if (activeTab === 'assignments') {
      return (
        <Button size="sm" onClick={() => setAssignmentModal(true)} leftIcon={<Plus className="h-4 w-4" />}>
          New assignment
        </Button>
      );
    }
    if (activeTab === 'trips') {
      return (
        <Button size="sm" onClick={() => setTripModal(true)} leftIcon={<Plus className="h-4 w-4" />}>
          Schedule trip
        </Button>
      );
    }
    if (activeTab === 'maintenance') {
      return (
        <Button size="sm" onClick={() => setMaintenanceModal(true)} leftIcon={<Wrench className="h-4 w-4" />}>
          Schedule maintenance
        </Button>
      );
    }
    if (activeTab === 'fuel') {
      return (
        <Button size="sm" onClick={() => setFuelModal(true)} leftIcon={<Fuel className="h-4 w-4" />}>
          Record fuel
        </Button>
      );
    }
    return null;
  })();

  const filterToolbar = (
    <>
      {statusOptions ? (
        <Select
          aria-label="Filter by status"
          className="w-full sm:w-48"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          options={[
            { value: '', label: 'All statuses' },
            ...statusOptions.map((status) => ({ value: status, label: humanizeStatus(status) })),
          ]}
        />
      ) : null}
      {showVehicleFilter ? (
        <Select
          aria-label="Filter by vehicle"
          className="w-full sm:w-56"
          value={vehicleFilter}
          searchable={vehicles.length > 10}
          onChange={(event) => setVehicleFilter(event.target.value)}
          options={[
            { value: '', label: 'All vehicles' },
            ...vehicles.map((vehicle) => ({ value: vehicle.id, label: vehicle.registrationNumber })),
          ]}
        />
      ) : null}
    </>
  );

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Transport"
        title="Fleet, routes and student transit"
        description="Register vehicles and drivers, build routes with their stops, assign students and keep servicing and fuel costs in one place."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={reload}
              isLoading={refreshing}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            {primaryAction}
          </>
        }
      />

      <Tabs activeTab={activeTab} onChange={(id) => setActiveTab(id as TabType)} tabs={TABS}>
        {error ? (
          <Card>
            <ErrorState
              title="Could not load transport data"
              description={error}
              action={
                <Button variant="outline" size="sm" onClick={reload}>
                  Try again
                </Button>
              }
            />
          </Card>
        ) : loading ? (
          <Card className="p-4 sm:p-5">
            <SkeletonTable rows={6} />
          </Card>
        ) : (
          <>
            <TabsContent value="overview">
              <OverviewTab
                metrics={metrics}
                trips={recentTrips}
                driverNameById={driverNameById}
                canManage={canManage}
                busyId={busyId}
                onStart={(trip) =>
                  void runAction(
                    trip.id,
                    () => apiFetch(`/transport/trips/${trip.id}/start`, { method: 'POST' }),
                    'Trip started.',
                  )
                }
                onComplete={(trip) =>
                  void runAction(
                    trip.id,
                    () => apiFetch(`/transport/trips/${trip.id}/complete`, { method: 'POST' }),
                    'Trip completed.',
                  )
                }
              />
            </TabsContent>

            <TabsContent value="vehicles">
              <VehiclesTab
                rows={filteredVehicles}
                canManage={canManage}
                toolbar={filterToolbar}
                onEdit={(vehicle) => setVehicleModal(vehicle)}
                onCreate={() => setVehicleModal('new')}
                activeFilterCount={activeFilterCount}
              />
            </TabsContent>

            <TabsContent value="drivers">
              <DriversTab
                rows={filteredDrivers}
                canManage={canManage}
                toolbar={filterToolbar}
                onEdit={(driver) => setDriverModal(driver)}
                onCreate={() => setDriverModal('new')}
                activeFilterCount={activeFilterCount}
              />
            </TabsContent>

            <TabsContent value="routes">
              <RoutesTab
                rows={filteredRoutes}
                canManage={canManage}
                busyId={busyId}
                toolbar={filterToolbar}
                onStops={(route) => setStopsModal(route)}
                onEdit={(route) => setRouteModal(route)}
                onCreate={() => setRouteModal('new')}
                onToggleStatus={(route) =>
                  void runAction(
                    route.id,
                    () =>
                      apiFetch(`/transport/routes/${route.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ status: route.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' }),
                      }),
                    route.status === 'ACTIVE' ? 'Route deactivated.' : 'Route activated.',
                  )
                }
                activeFilterCount={activeFilterCount}
              />
            </TabsContent>

            <TabsContent value="assignments">
              <AssignmentsTab
                rows={filteredAssignments}
                currency={schoolCurrency}
                canManage={canManage}
                busyId={busyId}
                toolbar={filterToolbar}
                onCreate={() => setAssignmentModal(true)}
                onEnd={(assignment) =>
                  setPending({
                    id: assignment.id,
                    title: 'End transport assignment',
                    description: `End the transport assignment for ${staffName(assignment.student)} on ${
                      assignment.route?.name ?? 'this route'
                    }? The student will no longer be picked up on this route.`,
                    confirmLabel: 'End assignment',
                    variant: 'danger',
                    successMessage: 'Assignment ended.',
                    action: () =>
                      apiFetch(`/transport/assignments/${assignment.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ status: 'ENDED', endDate: new Date().toISOString() }),
                      }),
                  })
                }
                activeFilterCount={activeFilterCount}
              />
            </TabsContent>

            <TabsContent value="trips">
              <TripsTab
                rows={filteredTrips}
                canManage={canManage}
                busyId={busyId}
                toolbar={filterToolbar}
                onCreate={() => setTripModal(true)}
                onStart={(trip) =>
                  void runAction(
                    trip.id,
                    () => apiFetch(`/transport/trips/${trip.id}/start`, { method: 'POST' }),
                    'Trip started.',
                  )
                }
                onComplete={(trip) =>
                  void runAction(
                    trip.id,
                    () => apiFetch(`/transport/trips/${trip.id}/complete`, { method: 'POST' }),
                    'Trip completed.',
                  )
                }
                activeFilterCount={activeFilterCount}
              />
            </TabsContent>

            <TabsContent value="maintenance">
              <MaintenanceTab
                rows={filteredMaintenance}
                currency={schoolCurrency}
                canManage={canManage}
                busyId={busyId}
                toolbar={filterToolbar}
                onCreate={() => setMaintenanceModal(true)}
                onComplete={(record) =>
                  setPending({
                    id: record.id,
                    title: 'Complete maintenance',
                    description: `Mark ${record.type} for ${
                      record.vehicle?.registrationNumber ?? 'this vehicle'
                    } as completed? The vehicle returns to service.`,
                    confirmLabel: 'Mark completed',
                    successMessage: 'Maintenance completed.',
                    action: () =>
                      apiFetch(`/transport/maintenance/${record.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({
                          status: 'COMPLETED',
                          completedDate: new Date().toISOString(),
                        }),
                      }),
                  })
                }
                activeFilterCount={activeFilterCount}
              />
            </TabsContent>

            <TabsContent value="fuel">
              <FuelTab
                rows={filteredFuel}
                total={fuelTotal}
                currency={schoolCurrency}
                canManage={canManage}
                toolbar={filterToolbar}
                onCreate={() => setFuelModal(true)}
                activeFilterCount={activeFilterCount}
              />
            </TabsContent>
          </>
        )}
      </Tabs>

      {vehicleModal ? (
        <VehicleModal
          vehicle={vehicleModal === 'new' ? null : vehicleModal}
          onClose={() => setVehicleModal(null)}
          onSaved={() => {
            setVehicleModal(null);
            showFeedback('SUCCESS', vehicleModal === 'new' ? 'Vehicle registered.' : 'Vehicle updated.');
            reload();
          }}
        />
      ) : null}

      {driverModal ? (
        <DriverModal
          driver={driverModal === 'new' ? null : driverModal}
          staff={staff}
          staffError={staffError}
          onClose={() => setDriverModal(null)}
          onSaved={() => {
            setDriverModal(null);
            showFeedback('SUCCESS', driverModal === 'new' ? 'Driver authorised.' : 'Driver updated.');
            reload();
          }}
        />
      ) : null}

      {routeModal ? (
        <RouteModal
          route={routeModal === 'new' ? null : routeModal}
          onClose={() => setRouteModal(null)}
          onSaved={() => {
            setRouteModal(null);
            showFeedback('SUCCESS', routeModal === 'new' ? 'Route created.' : 'Route updated.');
            reload();
          }}
        />
      ) : null}

      {stopsModal ? (
        <StopsModal
          route={stopsModal}
          canManage={canManage}
          onClose={() => setStopsModal(null)}
          onChanged={reload}
        />
      ) : null}

      {assignmentModal ? (
        <AssignmentModal
          routes={routes}
          currency={schoolCurrency}
          onClose={() => setAssignmentModal(false)}
          onSaved={() => {
            setAssignmentModal(false);
            showFeedback('SUCCESS', 'Transport assignment created.');
            reload();
          }}
        />
      ) : null}

      {tripModal ? (
        <TripModal
          routes={routes.filter((route) => route.status === 'ACTIVE')}
          vehicles={vehicles.filter((vehicle) => !['RETIRED', 'OUT_OF_SERVICE'].includes(vehicle.status))}
          drivers={drivers.filter((driver) => driver.status === 'ACTIVE')}
          onClose={() => setTripModal(false)}
          onSaved={() => {
            setTripModal(false);
            showFeedback('SUCCESS', 'Trip scheduled.');
            reload();
          }}
        />
      ) : null}

      {maintenanceModal ? (
        <MaintenanceModal
          vehicles={vehicles}
          currency={schoolCurrency}
          onClose={() => setMaintenanceModal(false)}
          onSaved={() => {
            setMaintenanceModal(false);
            showFeedback('SUCCESS', 'Maintenance scheduled.');
            reload();
          }}
        />
      ) : null}

      {fuelModal ? (
        <FuelModal
          vehicles={vehicles}
          currency={schoolCurrency}
          onClose={() => setFuelModal(false)}
          onSaved={() => {
            setFuelModal(false);
            showFeedback('SUCCESS', 'Fuel purchase recorded.');
            reload();
          }}
        />
      ) : null}

      <ConfirmDialog
        isOpen={Boolean(pending)}
        onClose={() => setPending(null)}
        onConfirm={() => void confirmPending()}
        title={pending?.title ?? ''}
        description={pending?.description}
        confirmLabel={pending?.confirmLabel ?? 'Confirm'}
        variant={pending?.variant ?? 'primary'}
        isLoading={Boolean(pending) && busyId === pending?.id}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Overview                                                            */
/* ------------------------------------------------------------------ */

function KpiTile({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: number;
  hint: string;
  icon: React.ReactNode;
}) {
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-overline">{label}</p>
          <p className="text-2xl font-semibold text-foreground">{value}</p>
          <p className="text-xs text-muted-foreground">{hint}</p>
        </div>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-surface bg-muted text-muted-foreground">
          {icon}
        </span>
      </div>
    </Card>
  );
}

function OverviewTab({
  metrics,
  trips,
  driverNameById,
  canManage,
  busyId,
  onStart,
  onComplete,
}: {
  metrics: DashboardMetrics | null;
  trips: Trip[];
  driverNameById: Map<string, string>;
  canManage: boolean;
  busyId: string | null;
  onStart: (trip: Trip) => void;
  onComplete: (trip: Trip) => void;
}) {
  const columns: DataTableColumn<Trip>[] = [
    {
      key: 'route',
      header: 'Route',
      accessor: (row) => row.route?.name ?? '',
      cell: (row) => (
        <div>
          <p className="font-medium text-foreground">{row.route?.name ?? '-'}</p>
          <p className="text-xs text-muted-foreground">{formatDate(row.date)}</p>
        </div>
      ),
    },
    {
      key: 'vehicle',
      header: 'Vehicle',
      accessor: (row) => row.vehicle?.registrationNumber ?? '',
      cell: (row) => <span className="font-mono text-xs">{row.vehicle?.registrationNumber ?? '-'}</span>,
    },
    {
      key: 'driver',
      header: 'Driver',
      accessor: (row) => row.driver?.staff ? staffName(row.driver.staff) : driverNameById.get(row.driverId) ?? '',
      cell: (row) => (row.driver?.staff ? staffName(row.driver.staff) : driverNameById.get(row.driverId) ?? '-'),
    },
    {
      key: 'status',
      header: 'Status',
      accessor: (row) => row.status,
      cell: (row) => <StatusBadge status={row.status} />,
    },
  ];

  const readiness: Array<{ label: string; value: number }> = [
    { label: 'Available', value: metrics?.availableVehicles ?? 0 },
    { label: 'In service', value: metrics?.activeVehicles ?? 0 },
    { label: 'In maintenance', value: metrics?.maintenanceVehicles ?? 0 },
    { label: 'Maintenance due', value: metrics?.maintenanceDue ?? 0 },
    { label: 'Delayed trips today', value: metrics?.delayedTrips ?? 0 },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <KpiTile
          label="Active fleet"
          value={metrics?.activeVehicles ?? 0}
          hint="Vehicles in service"
          icon={<Bus className="h-4 w-4" />}
        />
        <KpiTile
          label="Available"
          value={metrics?.availableVehicles ?? 0}
          hint="Ready to deploy"
          icon={<CheckCheck className="h-4 w-4" />}
        />
        <KpiTile
          label="Active routes"
          value={metrics?.activeRoutes ?? 0}
          hint="Established lines"
          icon={<MapPin className="h-4 w-4" />}
        />
        <KpiTile
          label="Students"
          value={metrics?.studentsAssigned ?? 0}
          hint="Assigned to transport"
          icon={<Users className="h-4 w-4" />}
        />
        <KpiTile
          label="Trips today"
          value={metrics?.totalTripsToday ?? 0}
          hint={`${metrics?.tripsInProgress ?? 0} in progress`}
          icon={<Navigation className="h-4 w-4" />}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Today and upcoming trips</CardTitle>
            <CardDescription>Every trip scheduled from today onwards, newest first.</CardDescription>
          </CardHeader>
          <CardContent>
            <DataTable
              data={trips}
              columns={columns}
              getRowId={(row) => row.id}
              caption="Trips scheduled today and later"
              pageSize={10}
              empty={{
                title: 'No trips scheduled',
                description: 'Schedule a trip from the Trips tab once a route, vehicle and driver exist.',
                icon: <Navigation className="h-6 w-6" />,
              }}
              rowActions={
                canManage
                  ? (row) => (
                      <div className="flex items-center justify-end gap-2">
                        {STARTABLE_TRIP_STATUSES.includes(row.status) ? (
                          <Button
                            variant="outline"
                            size="xs"
                            isLoading={busyId === row.id}
                            onClick={() => onStart(row)}
                          >
                            Start
                          </Button>
                        ) : null}
                        {COMPLETABLE_TRIP_STATUSES.includes(row.status) ? (
                          <Button size="xs" isLoading={busyId === row.id} onClick={() => onComplete(row)}>
                            Complete
                          </Button>
                        ) : null}
                      </div>
                    )
                  : undefined
              }
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Fleet readiness</CardTitle>
            <CardDescription>
              {metrics?.activeDrivers ?? 0} active driver{(metrics?.activeDrivers ?? 0) === 1 ? '' : 's'} available for
              dispatch.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="divide-y divide-border">
              {readiness.map((row) => (
                <div key={row.label} className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0">
                  <dt className="text-sm text-muted-foreground">{row.label}</dt>
                  <dd className="text-sm font-semibold text-foreground">{row.value}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* List tabs                                                           */
/* ------------------------------------------------------------------ */

interface ListTabProps {
  canManage: boolean;
  toolbar: React.ReactNode;
  onCreate: () => void;
  activeFilterCount: number;
}

function resetAction(activeFilterCount: number) {
  return activeFilterCount > 0 ? undefined : undefined;
}

function VehiclesTab({
  rows,
  canManage,
  toolbar,
  onEdit,
  onCreate,
  activeFilterCount,
}: ListTabProps & { rows: Vehicle[]; onEdit: (vehicle: Vehicle) => void }) {
  const columns: DataTableColumn<Vehicle>[] = [
    {
      key: 'registrationNumber',
      header: 'Registration',
      accessor: (row) => row.registrationNumber,
      sortable: true,
      cell: (row) => (
        <div>
          <p className="font-medium text-foreground">{row.registrationNumber}</p>
          <p className="text-xs text-muted-foreground">{row.type || 'Vehicle'}</p>
        </div>
      ),
    },
    {
      key: 'makeModel',
      header: 'Make / model',
      accessor: (row) => `${row.make ?? ''} ${row.model ?? ''}`.trim(),
      sortable: true,
      cell: (row) => `${row.make ?? ''} ${row.model ?? ''}`.trim() || '-',
    },
    {
      key: 'year',
      header: 'Year',
      accessor: (row) => row.year ?? null,
      sortable: true,
      align: 'right',
      cell: (row) => row.year ?? '-',
    },
    {
      key: 'seatingCapacity',
      header: 'Seats',
      accessor: (row) => row.seatingCapacity,
      sortable: true,
      align: 'right',
      cell: (row) => row.seatingCapacity,
    },
    {
      key: 'currentMileage',
      header: 'Mileage',
      accessor: (row) => row.currentMileage ?? null,
      sortable: true,
      align: 'right',
      cell: (row) => formatNumber(row.currentMileage, ' km'),
    },
    {
      key: 'insurance',
      header: 'Insurance',
      accessor: (row) => row.insuranceNumber ?? '',
      cell: (row) => (
        <div>
          <p className="text-sm">{row.insuranceNumber || '-'}</p>
          <p className="text-xs text-muted-foreground">
            {row.insuranceExpiry ? `Expires ${formatDate(row.insuranceExpiry)}` : 'No expiry recorded'}
          </p>
        </div>
      ),
    },
    {
      key: 'drivers',
      header: 'Drivers',
      accessor: (row) => (row.driverAssignments ?? []).map((item) => staffName(item.driver?.staff)).join(' '),
      cell: (row) => {
        const assigned = row.driverAssignments ?? [];
        if (assigned.length === 0) return <span className="text-muted-foreground">None assigned</span>;
        return (
          <span>
            {assigned.map((item) => staffName(item.driver?.staff)).join(', ')}
          </span>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      accessor: (row) => row.status,
      sortable: true,
      cell: (row) => <StatusBadge status={row.status} />,
    },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Vehicles</CardTitle>
        <CardDescription>
          {rows.length} vehicle{rows.length === 1 ? '' : 's'} in the fleet. Registration numbers are unique per school.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <DataTable
          data={rows}
          columns={columns}
          getRowId={(row) => row.id}
          caption="Fleet vehicles"
          searchable
          searchPlaceholder="Registration, make, model or type"
          toolbar={toolbar}
          pageSize={10}
          empty={{
            title: activeFilterCount ? 'No vehicles match these filters' : 'No vehicles registered',
            description: activeFilterCount
              ? 'Reset the status filter to see the whole fleet.'
              : 'Register the school fleet so routes, trips and maintenance can be scheduled.',
            icon: <Bus className="h-6 w-6" />,
            action:
              canManage && !activeFilterCount ? (
                <Button onClick={onCreate} leftIcon={<Plus className="h-4 w-4" />}>
                  Register the first vehicle
                </Button>
              ) : undefined,
          }}
          rowActions={
            canManage
              ? (row) => (
                  <Button variant="outline" size="xs" onClick={() => onEdit(row)} leftIcon={<PencilLine className="h-3.5 w-3.5" />}>
                    Edit
                  </Button>
                )
              : undefined
          }
        />
      </CardContent>
    </Card>
  );
}

function DriversTab({
  rows,
  canManage,
  toolbar,
  onEdit,
  onCreate,
  activeFilterCount,
}: ListTabProps & { rows: Driver[]; onEdit: (driver: Driver) => void }) {
  const columns: DataTableColumn<Driver>[] = [
    {
      key: 'name',
      header: 'Driver',
      accessor: (row) => staffName(row.staff),
      sortable: true,
      cell: (row) => (
        <div>
          <p className="font-medium text-foreground">{staffName(row.staff)}</p>
          <p className="text-xs text-muted-foreground">{row.staff?.employeeId || 'No employee ID'}</p>
        </div>
      ),
    },
    {
      key: 'licence',
      header: 'Licence',
      accessor: (row) => `${row.licenseNumber} ${row.licenseClass}`,
      sortable: true,
      cell: (row) => (
        <div>
          <p className="text-sm">{row.licenseNumber}</p>
          <p className="text-xs text-muted-foreground">{row.licenseClass}</p>
        </div>
      ),
    },
    {
      key: 'licenseExpiry',
      header: 'Licence expiry',
      accessor: (row) => row.licenseExpiry,
      sortable: true,
      cell: (row) => {
        const expired = new Date(row.licenseExpiry).getTime() < Date.now();
        return (
          <span className={expired ? 'font-medium text-destructive' : undefined}>
            {formatDate(row.licenseExpiry)}
            {expired ? ' (expired)' : ''}
          </span>
        );
      },
    },
    {
      key: 'vehicles',
      header: 'Vehicles',
      accessor: (row) => (row.vehicleAssignments ?? []).map((item) => item.vehicle?.registrationNumber ?? '').join(' '),
      cell: (row) => {
        const assigned = (row.vehicleAssignments ?? []).map((item) => item.vehicle?.registrationNumber).filter(Boolean);
        return assigned.length ? (
          <span className="font-mono text-xs">{assigned.join(', ')}</span>
        ) : (
          <span className="text-muted-foreground">None</span>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      accessor: (row) => row.status,
      sortable: true,
      cell: (row) => <StatusBadge status={row.status} />,
    },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Drivers</CardTitle>
        <CardDescription>
          {rows.length} driver{rows.length === 1 ? '' : 's'}. Only active drivers can be scheduled on a trip.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <DataTable
          data={rows}
          columns={columns}
          getRowId={(row) => row.id}
          caption="Authorised drivers"
          searchable
          searchPlaceholder="Name, employee ID or licence"
          toolbar={toolbar}
          pageSize={10}
          empty={{
            title: activeFilterCount ? 'No drivers match these filters' : 'No drivers registered',
            description: activeFilterCount
              ? 'Reset the status filter to see every driver.'
              : 'Authorise a staff member as a driver so trips can be scheduled.',
            icon: <ShieldCheck className="h-6 w-6" />,
            action:
              canManage && !activeFilterCount ? (
                <Button onClick={onCreate} leftIcon={<Plus className="h-4 w-4" />}>
                  Add the first driver
                </Button>
              ) : undefined,
          }}
          rowActions={
            canManage
              ? (row) => (
                  <Button variant="outline" size="xs" onClick={() => onEdit(row)} leftIcon={<PencilLine className="h-3.5 w-3.5" />}>
                    Edit
                  </Button>
                )
              : undefined
          }
        />
      </CardContent>
    </Card>
  );
}

function RoutesTab({
  rows,
  canManage,
  busyId,
  toolbar,
  onStops,
  onEdit,
  onCreate,
  onToggleStatus,
  activeFilterCount,
}: ListTabProps & {
  rows: RouteRecord[];
  busyId: string | null;
  onStops: (route: RouteRecord) => void;
  onEdit: (route: RouteRecord) => void;
  onToggleStatus: (route: RouteRecord) => void;
}) {
  const columns: DataTableColumn<RouteRecord>[] = [
    {
      key: 'name',
      header: 'Route',
      accessor: (row) => `${row.name} ${row.code ?? ''}`,
      sortable: true,
      cell: (row) => (
        <div>
          <p className="font-medium text-foreground">{row.name}</p>
          <p className="text-xs text-muted-foreground">{row.code || 'No code'}</p>
          {row.description ? <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{row.description}</p> : null}
        </div>
      ),
    },
    {
      key: 'direction',
      header: 'Direction',
      accessor: (row) => row.direction ?? '',
      cell: (row) => humanizeStatus(row.direction),
    },
    {
      key: 'stops',
      header: 'Stops',
      accessor: (row) => row.stops?.length ?? 0,
      sortable: true,
      align: 'right',
      cell: (row) => row.stops?.length ?? 0,
    },
    {
      key: 'students',
      header: 'Students',
      accessor: (row) => row._count?.assignments ?? 0,
      sortable: true,
      align: 'right',
      cell: (row) => row._count?.assignments ?? 0,
    },
    {
      key: 'estimate',
      header: 'Distance / duration',
      accessor: (row) => row.estimatedDistance ?? null,
      sortable: true,
      cell: (row) => {
        const distance = formatNumber(row.estimatedDistance, ' km');
        const duration = row.estimatedDuration == null ? '-' : `${row.estimatedDuration} min`;
        return (
          <span className="text-sm">
            {distance} · {duration}
          </span>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      accessor: (row) => row.status,
      sortable: true,
      cell: (row) => <StatusBadge status={row.status} />,
    },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Routes</CardTitle>
        <CardDescription>
          {rows.length} route{rows.length === 1 ? '' : 's'}. Only active routes can take new assignments or trips.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <DataTable
          data={rows}
          columns={columns}
          getRowId={(row) => row.id}
          caption="Transport routes"
          searchable
          searchPlaceholder="Route name, code or description"
          toolbar={toolbar}
          pageSize={10}
          empty={{
            title: activeFilterCount ? 'No routes match these filters' : 'No routes yet',
            description: activeFilterCount
              ? 'Reset the status filter to see every route.'
              : 'Create a route, add its stops, then assign students to it.',
            icon: <MapPin className="h-6 w-6" />,
            action:
              canManage && !activeFilterCount ? (
                <Button onClick={onCreate} leftIcon={<Plus className="h-4 w-4" />}>
                  Create the first route
                </Button>
              ) : undefined,
          }}
          rowActions={(row) => (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button variant="outline" size="xs" onClick={() => onStops(row)} leftIcon={<MapPin className="h-3.5 w-3.5" />}>
                Stops
              </Button>
              {canManage ? (
                <>
                  <Button variant="ghost" size="xs" onClick={() => onEdit(row)} leftIcon={<PencilLine className="h-3.5 w-3.5" />}>
                    Edit
                  </Button>
                  <Button
                    variant={row.status === 'ACTIVE' ? 'outline' : 'primary'}
                    size="xs"
                    isLoading={busyId === row.id}
                    onClick={() => onToggleStatus(row)}
                  >
                    {row.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                  </Button>
                </>
              ) : null}
            </div>
          )}
        />
      </CardContent>
    </Card>
  );
}

function AssignmentsTab({
  rows,
  currency,
  canManage,
  busyId,
  toolbar,
  onCreate,
  onEnd,
  activeFilterCount,
}: ListTabProps & {
  rows: Assignment[];
  currency: string | null;
  busyId: string | null;
  onEnd: (assignment: Assignment) => void;
}) {
  const columns: DataTableColumn<Assignment>[] = [
    {
      key: 'student',
      header: 'Student',
      accessor: (row) => staffName(row.student),
      sortable: true,
      cell: (row) => (
        <div>
          <p className="font-medium text-foreground">{staffName(row.student)}</p>
          <p className="text-xs text-muted-foreground">{row.student?.studentNumber || '-'}</p>
        </div>
      ),
    },
    {
      key: 'route',
      header: 'Route',
      accessor: (row) => row.route?.name ?? '',
      sortable: true,
      cell: (row) => row.route?.name ?? '-',
    },
    {
      key: 'pickupStop',
      header: 'Pickup',
      accessor: (row) => row.pickupStop?.name ?? '',
      cell: (row) => row.pickupStop?.name || '-',
    },
    {
      key: 'dropoffStop',
      header: 'Drop-off',
      accessor: (row) => row.dropoffStop?.name ?? '',
      cell: (row) => row.dropoffStop?.name || '-',
    },
    {
      key: 'effectiveDate',
      header: 'Effective',
      accessor: (row) => row.effectiveDate ?? null,
      sortable: true,
      cell: (row) => (
        <div>
          <p className="text-sm">{formatDate(row.effectiveDate)}</p>
          {row.endDate ? <p className="text-xs text-muted-foreground">Ends {formatDate(row.endDate)}</p> : null}
        </div>
      ),
    },
    {
      key: 'feeAmount',
      header: 'Fee',
      accessor: (row) => row.feeAmount ?? null,
      sortable: true,
      align: 'right',
      cell: (row) => money(row.feeAmount, row.currency ?? currency),
    },
    {
      key: 'status',
      header: 'Status',
      accessor: (row) => row.status,
      sortable: true,
      cell: (row) => <StatusBadge status={row.status} />,
    },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Student assignments</CardTitle>
        <CardDescription>
          {rows.length} assignment{rows.length === 1 ? '' : 's'}. A student can hold one active assignment per route.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <DataTable
          data={rows}
          columns={columns}
          getRowId={(row) => row.id}
          caption="Student transport assignments"
          searchable
          searchPlaceholder="Student, student number, route or stop"
          toolbar={toolbar}
          pageSize={10}
          empty={{
            title: activeFilterCount ? 'No assignments match these filters' : 'No student assignments',
            description: activeFilterCount
              ? 'Reset the status filter to see every assignment.'
              : 'Assign a student to a route so their pickup and drop-off are tracked.',
            icon: <Users className="h-6 w-6" />,
            action:
              canManage && !activeFilterCount ? (
                <Button onClick={onCreate} leftIcon={<Plus className="h-4 w-4" />}>
                  Create the first assignment
                </Button>
              ) : undefined,
          }}
          rowActions={
            canManage
              ? (row) =>
                  row.status === 'ACTIVE' ? (
                    <Button variant="outline" size="xs" isLoading={busyId === row.id} onClick={() => onEnd(row)}>
                      End
                    </Button>
                  ) : (
                    <span className="text-xs text-muted-foreground">-</span>
                  )
              : undefined
          }
        />
      </CardContent>
    </Card>
  );
}

function TripsTab({
  rows,
  canManage,
  busyId,
  toolbar,
  onCreate,
  onStart,
  onComplete,
  activeFilterCount,
}: ListTabProps & {
  rows: Trip[];
  busyId: string | null;
  onStart: (trip: Trip) => void;
  onComplete: (trip: Trip) => void;
}) {
  const columns: DataTableColumn<Trip>[] = [
    {
      key: 'date',
      header: 'Date',
      accessor: (row) => row.date,
      sortable: true,
      cell: (row) => (
        <div>
          <p className="font-medium text-foreground">{formatDate(row.date)}</p>
          <p className="text-xs text-muted-foreground">
            {row.actualStartTime ? `Started ${formatTime(row.actualStartTime)}` : 'Not started'}
          </p>
        </div>
      ),
    },
    {
      key: 'route',
      header: 'Route',
      accessor: (row) => row.route?.name ?? '',
      sortable: true,
      cell: (row) => row.route?.name ?? '-',
    },
    {
      key: 'vehicle',
      header: 'Vehicle',
      accessor: (row) => row.vehicle?.registrationNumber ?? '',
      cell: (row) => <span className="font-mono text-xs">{row.vehicle?.registrationNumber ?? '-'}</span>,
    },
    {
      key: 'driver',
      header: 'Driver',
      accessor: (row) => staffName(row.driver?.staff),
      cell: (row) => staffName(row.driver?.staff),
    },
    {
      key: 'status',
      header: 'Status',
      accessor: (row) => row.status,
      sortable: true,
      cell: (row) => <StatusBadge status={row.status} />,
    },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Trips</CardTitle>
        <CardDescription>
          {rows.length} trip{rows.length === 1 ? '' : 's'} returned by the server (most recent 100).
        </CardDescription>
      </CardHeader>
      <CardContent>
        <DataTable
          data={rows}
          columns={columns}
          getRowId={(row) => row.id}
          caption="Scheduled trips"
          searchable
          searchPlaceholder="Route, vehicle or driver"
          toolbar={toolbar}
          pageSize={10}
          empty={{
            title: activeFilterCount ? 'No trips match these filters' : 'No trips scheduled',
            description: activeFilterCount
              ? 'Reset the filters to see every trip.'
              : 'Schedule a trip with an active route, an available vehicle and an active driver.',
            icon: <Navigation className="h-6 w-6" />,
            action:
              canManage && !activeFilterCount ? (
                <Button onClick={onCreate} leftIcon={<Plus className="h-4 w-4" />}>
                  Schedule the first trip
                </Button>
              ) : undefined,
          }}
          rowActions={
            canManage
              ? (row) => (
                  <div className="flex items-center justify-end gap-2">
                    {STARTABLE_TRIP_STATUSES.includes(row.status) ? (
                      <Button
                        variant="outline"
                        size="xs"
                        isLoading={busyId === row.id}
                        onClick={() => onStart(row)}
                        leftIcon={<Play className="h-3.5 w-3.5" />}
                      >
                        Start
                      </Button>
                    ) : null}
                    {COMPLETABLE_TRIP_STATUSES.includes(row.status) ? (
                      <Button
                        size="xs"
                        isLoading={busyId === row.id}
                        onClick={() => onComplete(row)}
                        leftIcon={<CheckCheck className="h-3.5 w-3.5" />}
                      >
                        Complete
                      </Button>
                    ) : null}
                    {!STARTABLE_TRIP_STATUSES.includes(row.status) && !COMPLETABLE_TRIP_STATUSES.includes(row.status) ? (
                      <span className="text-xs text-muted-foreground">-</span>
                    ) : null}
                  </div>
                )
              : undefined
          }
        />
      </CardContent>
    </Card>
  );
}

function MaintenanceTab({
  rows,
  currency,
  canManage,
  busyId,
  toolbar,
  onCreate,
  onComplete,
  activeFilterCount,
}: ListTabProps & {
  rows: MaintenanceRecord[];
  currency: string | null;
  busyId: string | null;
  onComplete: (record: MaintenanceRecord) => void;
}) {
  const columns: DataTableColumn<MaintenanceRecord>[] = [
    {
      key: 'vehicle',
      header: 'Vehicle',
      accessor: (row) => row.vehicle?.registrationNumber ?? '',
      sortable: true,
      cell: (row) => <span className="font-mono text-xs">{row.vehicle?.registrationNumber ?? '-'}</span>,
    },
    {
      key: 'type',
      header: 'Service',
      accessor: (row) => `${row.type} ${row.provider ?? ''}`,
      sortable: true,
      cell: (row) => (
        <div>
          <p className="font-medium text-foreground">{row.type}</p>
          <p className="text-xs text-muted-foreground">{row.provider || 'No provider recorded'}</p>
        </div>
      ),
    },
    {
      key: 'scheduledDate',
      header: 'Scheduled',
      accessor: (row) => row.scheduledDate ?? null,
      sortable: true,
      cell: (row) => formatDate(row.scheduledDate),
    },
    {
      key: 'completedDate',
      header: 'Completed',
      accessor: (row) => row.completedDate ?? null,
      sortable: true,
      cell: (row) => formatDate(row.completedDate),
    },
    {
      key: 'cost',
      header: 'Cost',
      accessor: (row) => row.cost ?? null,
      sortable: true,
      align: 'right',
      cell: (row) => money(row.cost, row.currency ?? currency),
    },
    {
      key: 'status',
      header: 'Status',
      accessor: (row) => row.status,
      sortable: true,
      cell: (row) => <StatusBadge status={row.status} />,
    },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Maintenance</CardTitle>
        <CardDescription>
          {rows.length} record{rows.length === 1 ? '' : 's'}. Scheduling a service marks the vehicle as in maintenance
          until the job is completed.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <DataTable
          data={rows}
          columns={columns}
          getRowId={(row) => row.id}
          caption="Vehicle maintenance records"
          searchable
          searchPlaceholder="Vehicle, service type or provider"
          toolbar={toolbar}
          pageSize={10}
          empty={{
            title: activeFilterCount ? 'No records match these filters' : 'No maintenance records',
            description: activeFilterCount
              ? 'Reset the filters to see every record.'
              : 'Schedule servicing to keep the fleet safe and roadworthy.',
            icon: <Wrench className="h-6 w-6" />,
            action:
              canManage && !activeFilterCount ? (
                <Button onClick={onCreate} leftIcon={<Wrench className="h-4 w-4" />}>
                  Schedule the first service
                </Button>
              ) : undefined,
          }}
          rowActions={
            canManage
              ? (row) =>
                  OPEN_MAINTENANCE_STATUSES.includes(row.status) ? (
                    <Button variant="outline" size="xs" isLoading={busyId === row.id} onClick={() => onComplete(row)}>
                      Complete
                    </Button>
                  ) : (
                    <span className="text-xs text-muted-foreground">-</span>
                  )
              : undefined
          }
        />
      </CardContent>
    </Card>
  );
}

function FuelTab({
  rows,
  total,
  currency,
  canManage,
  toolbar,
  onCreate,
  activeFilterCount,
}: ListTabProps & { rows: FuelRecord[]; total: number; currency: string | null }) {
  const columns: DataTableColumn<FuelRecord>[] = [
    {
      key: 'date',
      header: 'Date',
      accessor: (row) => row.date,
      sortable: true,
      cell: (row) => formatDate(row.date),
    },
    {
      key: 'vehicle',
      header: 'Vehicle',
      accessor: (row) => row.vehicle?.registrationNumber ?? '',
      sortable: true,
      cell: (row) => <span className="font-mono text-xs">{row.vehicle?.registrationNumber ?? '-'}</span>,
    },
    {
      key: 'fuelType',
      header: 'Fuel',
      accessor: (row) => row.fuelType,
      sortable: true,
      cell: (row) => row.fuelType,
    },
    {
      key: 'quantity',
      header: 'Quantity',
      accessor: (row) => Number(row.quantity),
      sortable: true,
      align: 'right',
      cell: (row) => formatNumber(row.quantity, ' L'),
    },
    {
      key: 'unitPrice',
      header: 'Unit price',
      accessor: (row) => Number(row.unitPrice),
      sortable: true,
      align: 'right',
      cell: (row) => money(row.unitPrice, row.currency ?? currency),
    },
    {
      key: 'totalCost',
      header: 'Total',
      accessor: (row) => Number(row.totalCost),
      sortable: true,
      align: 'right',
      cell: (row) => <span className="font-medium">{money(row.totalCost, row.currency ?? currency)}</span>,
    },
    {
      key: 'supplier',
      header: 'Supplier',
      accessor: (row) => row.supplier ?? '',
      cell: (row) => row.supplier || '-',
    },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Fuel purchases</CardTitle>
        <CardDescription>
          {rows.length} record{rows.length === 1 ? '' : 's'} loaded. Total cost across these records:{' '}
          <span className="font-medium text-foreground">{money(total, currency)}</span>
        </CardDescription>
      </CardHeader>
      <CardContent>
        <DataTable
          data={rows}
          columns={columns}
          getRowId={(row) => row.id}
          caption="Fuel purchase records"
          searchable
          searchPlaceholder="Vehicle, fuel type or supplier"
          toolbar={toolbar}
          pageSize={10}
          empty={{
            title: activeFilterCount ? 'No records match these filters' : 'No fuel records',
            description: activeFilterCount
              ? 'Reset the vehicle filter to see every purchase.'
              : 'Record fuel purchases to track running costs per vehicle.',
            icon: <Fuel className="h-6 w-6" />,
            action:
              canManage && !activeFilterCount ? (
                <Button onClick={onCreate} leftIcon={<Fuel className="h-4 w-4" />}>
                  Record the first purchase
                </Button>
              ) : undefined,
          }}
        />
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Modals                                                              */
/* ------------------------------------------------------------------ */

function ModalError({ message }: { message: string }) {
  if (!message) return null;
  return (
    <Alert type="error" compact>
      {message}
    </Alert>
  );
}

function VehicleModal({
  vehicle,
  onClose,
  onSaved,
}: {
  vehicle: Vehicle | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isNew = !vehicle;
  const [form, setForm] = useState({
    registrationNumber: vehicle?.registrationNumber ?? '',
    make: vehicle?.make ?? '',
    model: vehicle?.model ?? '',
    year: vehicle?.year ? String(vehicle.year) : '',
    type: vehicle?.type ?? 'Bus',
    seatingCapacity: vehicle?.seatingCapacity ? String(vehicle.seatingCapacity) : '30',
    status: vehicle?.status ?? 'AVAILABLE',
    currentMileage: vehicle?.currentMileage != null ? String(vehicle.currentMileage) : '',
    insuranceNumber: vehicle?.insuranceNumber ?? '',
    insuranceExpiry: isoDate(vehicle?.insuranceExpiry),
    notes: vehicle?.notes ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const capacity = Number(form.seatingCapacity);
    const maxYear = new Date().getFullYear() + 1;
    if (!form.registrationNumber.trim()) {
      setError('Enter the registration number.');
      return;
    }
    if (!Number.isInteger(capacity) || capacity < 1) {
      setError('Seating capacity must be a whole number of at least 1.');
      return;
    }
    if (form.year.trim()) {
      const year = Number(form.year);
      if (!Number.isInteger(year) || year < 1950 || year > maxYear) {
        setError(`Vehicle year must be between 1950 and ${maxYear}.`);
        return;
      }
    }
    if (form.currentMileage.trim() && Number(form.currentMileage) < 0) {
      setError('Mileage cannot be negative.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const payload: Record<string, unknown> = {
        registrationNumber: form.registrationNumber.trim(),
        make: form.make.trim() || undefined,
        model: form.model.trim() || undefined,
        type: form.type.trim() || undefined,
        seatingCapacity: capacity,
        status: form.status,
        insuranceNumber: form.insuranceNumber.trim() || undefined,
        insuranceExpiry: form.insuranceExpiry || (isNew ? undefined : null),
        notes: form.notes.trim() || (isNew ? undefined : null),
      };
      if (form.year.trim()) payload.year = Number(form.year);
      if (form.currentMileage.trim()) payload.currentMileage = Number(form.currentMileage);
      await apiFetch(isNew ? '/transport/vehicles' : `/transport/vehicles/${vehicle!.id}`, {
        method: isNew ? 'POST' : 'PATCH',
        body: JSON.stringify(payload),
      });
      onSaved();
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={isNew ? 'Register vehicle' : `Edit ${vehicle!.registrationNumber}`}
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="vehicle-form" isLoading={saving}>
            {isNew ? 'Register vehicle' : 'Save changes'}
          </Button>
        </>
      }
    >
      <form id="vehicle-form" onSubmit={submit} className="space-y-4">
        <ModalError message={error} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Registration number *"
            required
            placeholder="e.g. GT 1234-22"
            value={form.registrationNumber}
            onChange={(event) => setForm({ ...form, registrationNumber: event.target.value })}
          />
          <Select
            label="Status"
            value={form.status}
            options={VEHICLE_STATUSES.map((status) => ({ value: status, label: humanizeStatus(status) }))}
            onChange={(event) => setForm({ ...form, status: event.target.value })}
          />
          <Input label="Make" value={form.make} onChange={(event) => setForm({ ...form, make: event.target.value })} />
          <Input label="Model" value={form.model} onChange={(event) => setForm({ ...form, model: event.target.value })} />
          <Input
            label="Year"
            type="number"
            min={1950}
            max={new Date().getFullYear() + 1}
            value={form.year}
            onChange={(event) => setForm({ ...form, year: event.target.value })}
          />
          <Input
            label="Vehicle type"
            placeholder="e.g. Bus, Van"
            value={form.type}
            onChange={(event) => setForm({ ...form, type: event.target.value })}
          />
          <Input
            label="Seating capacity *"
            type="number"
            min={1}
            required
            value={form.seatingCapacity}
            onChange={(event) => setForm({ ...form, seatingCapacity: event.target.value })}
          />
          <Input
            label="Current mileage (km)"
            type="number"
            min={0}
            value={form.currentMileage}
            onChange={(event) => setForm({ ...form, currentMileage: event.target.value })}
          />
          <Input
            label="Insurance number"
            value={form.insuranceNumber}
            onChange={(event) => setForm({ ...form, insuranceNumber: event.target.value })}
          />
          <DateField
            label="Insurance expiry"
            value={form.insuranceExpiry}
            onChange={(value) => setForm({ ...form, insuranceExpiry: value })}
          />
        </div>
        <Textarea
          label="Notes"
          rows={3}
          value={form.notes}
          onChange={(event) => setForm({ ...form, notes: event.target.value })}
        />
      </form>
    </Modal>
  );
}

function DriverModal({
  driver,
  staff,
  staffError,
  onClose,
  onSaved,
}: {
  driver: Driver | null;
  staff: StaffMember[];
  staffError: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isNew = !driver;
  const [form, setForm] = useState({
    staffId: driver?.staffId ?? '',
    licenseNumber: driver?.licenseNumber ?? '',
    licenseClass: driver?.licenseClass ?? '',
    licenseExpiry: isoDate(driver?.licenseExpiry),
    status: driver?.status ?? 'ACTIVE',
    notes: driver?.notes ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (isNew && !form.staffId) {
      setError('Select the staff member who will drive.');
      return;
    }
    if (!form.licenseNumber.trim() || !form.licenseClass.trim() || !form.licenseExpiry) {
      setError('Licence number, class and expiry date are required.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const payload: Record<string, unknown> = {
        licenseNumber: form.licenseNumber.trim(),
        licenseClass: form.licenseClass.trim(),
        licenseExpiry: form.licenseExpiry,
        status: form.status,
        notes: form.notes.trim() || (isNew ? undefined : null),
      };
      if (isNew) payload.staffId = form.staffId;
      await apiFetch(isNew ? '/transport/drivers' : `/transport/drivers/${driver!.id}`, {
        method: isNew ? 'POST' : 'PATCH',
        body: JSON.stringify(payload),
      });
      onSaved();
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={isNew ? 'Authorise driver' : `Edit ${staffName(driver!.staff)}`}
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="driver-form" isLoading={saving} disabled={isNew && staff.length === 0}>
            {isNew ? 'Authorise driver' : 'Save changes'}
          </Button>
        </>
      }
    >
      <form id="driver-form" onSubmit={submit} className="space-y-4">
        <ModalError message={error} />
        {isNew ? (
          <>
            {staffError ? (
              <Alert type="warning" title="Staff list unavailable">
                {staffError} Ask a school administrator to authorise this driver.
              </Alert>
            ) : null}
            <Select
              label="Staff member *"
              value={form.staffId}
              searchable={staff.length > 10}
              options={[
                { value: '', label: staff.length ? 'Select staff member' : 'No staff records available' },
                ...staff.map((member) => ({
                  value: member.id,
                  label: `${member.firstName ?? ''} ${member.lastName ?? ''}`.trim(),
                  description: member.employeeId ?? undefined,
                })),
              ]}
              onChange={(event) => setForm({ ...form, staffId: event.target.value })}
            />
          </>
        ) : (
          <Alert type="info" compact>
            Driver: {staffName(driver!.staff)}
            {driver!.staff?.employeeId ? ` (${driver!.staff.employeeId})` : ''}
          </Alert>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Licence number *"
            required
            value={form.licenseNumber}
            onChange={(event) => setForm({ ...form, licenseNumber: event.target.value })}
          />
          <Input
            label="Licence class *"
            required
            placeholder="e.g. Class D"
            value={form.licenseClass}
            onChange={(event) => setForm({ ...form, licenseClass: event.target.value })}
          />
          <DateField
            label="Licence expiry *"
            required
            value={form.licenseExpiry}
            onChange={(value) => setForm({ ...form, licenseExpiry: value })}
          />
          <Select
            label="Status"
            value={form.status}
            options={DRIVER_STATUSES.map((status) => ({ value: status, label: humanizeStatus(status) }))}
            onChange={(event) => setForm({ ...form, status: event.target.value })}
          />
        </div>
        <Textarea
          label="Notes"
          rows={3}
          value={form.notes}
          onChange={(event) => setForm({ ...form, notes: event.target.value })}
        />
      </form>
    </Modal>
  );
}

function RouteModal({
  route,
  onClose,
  onSaved,
}: {
  route: RouteRecord | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isNew = !route;
  const [form, setForm] = useState({
    name: route?.name ?? '',
    code: route?.code ?? '',
    direction: route?.direction ?? 'ROUND_TRIP',
    description: route?.description ?? '',
    estimatedDuration: route?.estimatedDuration != null ? String(route.estimatedDuration) : '',
    estimatedDistance: route?.estimatedDistance != null ? String(route.estimatedDistance) : '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.name.trim()) {
      setError('Enter a route name.');
      return;
    }
    if (form.estimatedDuration.trim() && !Number.isInteger(Number(form.estimatedDuration))) {
      setError('Estimated duration must be a whole number of minutes.');
      return;
    }
    if (form.estimatedDistance.trim() && Number(form.estimatedDistance) < 0) {
      setError('Estimated distance cannot be negative.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const payload: Record<string, unknown> = {
        name: form.name.trim(),
        code: form.code.trim() || undefined,
        direction: form.direction,
        description: form.description.trim() || undefined,
      };
      if (form.estimatedDuration.trim()) payload.estimatedDuration = Number(form.estimatedDuration);
      if (form.estimatedDistance.trim()) payload.estimatedDistance = Number(form.estimatedDistance);
      await apiFetch(isNew ? '/transport/routes' : `/transport/routes/${route!.id}`, {
        method: isNew ? 'POST' : 'PATCH',
        body: JSON.stringify(payload),
      });
      onSaved();
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={isNew ? 'New transport route' : `Edit ${route!.name}`}
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="route-form" isLoading={saving}>
            {isNew ? 'Create route' : 'Save changes'}
          </Button>
        </>
      }
    >
      <form id="route-form" onSubmit={submit} className="space-y-4">
        <ModalError message={error} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Route name *"
            required
            placeholder="e.g. North Ridge Express"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <Input label="Route code" value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value })} />
          <Select
            label="Direction"
            value={form.direction}
            options={DIRECTIONS}
            onChange={(event) => setForm({ ...form, direction: event.target.value })}
          />
          <Input
            label="Estimated duration (minutes)"
            type="number"
            min={1}
            value={form.estimatedDuration}
            onChange={(event) => setForm({ ...form, estimatedDuration: event.target.value })}
          />
          <Input
            label="Estimated distance (km)"
            type="number"
            min={0}
            step="0.1"
            value={form.estimatedDistance}
            onChange={(event) => setForm({ ...form, estimatedDistance: event.target.value })}
          />
        </div>
        <Textarea
          label="Description"
          rows={3}
          value={form.description}
          onChange={(event) => setForm({ ...form, description: event.target.value })}
        />
      </form>
    </Modal>
  );
}

function StopsModal({
  route,
  canManage,
  onClose,
  onChanged,
}: {
  route: RouteRecord;
  canManage: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [stops, setStops] = useState<RouteStop[]>(route.stops ?? []);
  const [loadingStops, setLoadingStops] = useState(false);
  const [form, setForm] = useState({ name: '', address: '', sequence: '', estimatedArrivalTime: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const nextSequence = useMemo(
    () => stops.reduce((max, stop) => Math.max(max, stop.sequence ?? 0), 0) + 1,
    [stops],
  );

  const refreshStops = useCallback(async () => {
    setLoadingStops(true);
    try {
      const data = await apiFetch('/transport/routes');
      const match = toArray<RouteRecord>(data).find((item) => item.id === route.id);
      setStops(match?.stops ?? []);
    } catch {
      // Keep the list already on screen; the add form reports its own errors.
    } finally {
      setLoadingStops(false);
    }
  }, [route.id]);

  useEffect(() => {
    void refreshStops();
  }, [refreshStops]);

  useEffect(() => {
    setForm((previous) => ({ ...previous, sequence: String(nextSequence) }));
  }, [nextSequence]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.name.trim()) {
      setError('Enter a stop name.');
      return;
    }
    const sequence = Number(form.sequence);
    if (!Number.isInteger(sequence) || sequence < 1) {
      setError('Sequence must be a positive whole number.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await apiFetch(`/transport/routes/${route.id}/stops`, {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          address: form.address.trim() || undefined,
          sequence,
          estimatedArrivalTime: form.estimatedArrivalTime.trim() || undefined,
        }),
      });
      showFeedback('SUCCESS', 'Stop added to route.');
      setForm({ name: '', address: '', sequence: '', estimatedArrivalTime: '' });
      await refreshStops();
      onChanged();
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal isOpen onClose={onClose} title={`Stops on ${route.name}`} size="lg">
      <div className="space-y-5">
        {stops.length === 0 ? (
          <EmptyState
            icon={<MapPin className="h-6 w-6" />}
            title={loadingStops ? 'Loading stops…' : 'No stops added yet'}
            description="Stops define where students are picked up and dropped off on this route."
          />
        ) : (
          <ol className="space-y-2">
            {stops.map((stop) => (
              <li key={stop.id} className="flex items-start gap-3 rounded-surface border border-border p-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-foreground">
                  {stop.sequence}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{stop.name}</p>
                  {stop.address || stop.estimatedArrivalTime ? (
                    <p className="truncate text-xs text-muted-foreground">
                      {[stop.address, stop.estimatedArrivalTime].filter(Boolean).join(' • ')}
                    </p>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        )}

        {canManage ? (
          <form onSubmit={submit} className="space-y-4 rounded-surface border border-border p-4">
            <ModalError message={error} />
            <p className="text-overline">Add a stop</p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label="Stop name *"
                required
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
              />
              <Input
                label="Sequence *"
                type="number"
                min={1}
                required
                value={form.sequence}
                onChange={(event) => setForm({ ...form, sequence: event.target.value })}
              />
              <Input
                label="Address"
                value={form.address}
                onChange={(event) => setForm({ ...form, address: event.target.value })}
              />
              <Input
                label="Estimated arrival"
                placeholder="e.g. 07:15"
                value={form.estimatedArrivalTime}
                onChange={(event) => setForm({ ...form, estimatedArrivalTime: event.target.value })}
              />
            </div>
            <div className="flex justify-end">
              <Button type="submit" size="sm" isLoading={saving}>
                Add stop
              </Button>
            </div>
          </form>
        ) : null}
      </div>
    </Modal>
  );
}

function AssignmentModal({
  routes,
  currency,
  onClose,
  onSaved,
}: {
  routes: RouteRecord[];
  currency: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [student, setStudent] = useState<any | null>(null);
  const [form, setForm] = useState({
    routeId: '',
    pickupStopId: '',
    dropoffStopId: '',
    effectiveDate: todayIso(),
    feeAmount: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const activeRoutes = routes.filter((route) => route.status === 'ACTIVE');
  const selectedRoute = activeRoutes.find((route) => route.id === form.routeId);
  const stops = selectedRoute?.stops ?? [];

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!student) {
      setError('Select a student.');
      return;
    }
    if (!form.routeId) {
      setError('Select a route.');
      return;
    }
    if (!form.effectiveDate) {
      setError('Choose the date the assignment starts.');
      return;
    }
    const fee = form.feeAmount.trim() ? Number(form.feeAmount) : undefined;
    if (fee !== undefined && (!Number.isFinite(fee) || fee < 0)) {
      setError('The transport fee cannot be negative.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await apiFetch('/transport/assignments', {
        method: 'POST',
        body: JSON.stringify({
          studentId: student.id,
          routeId: form.routeId,
          pickupStopId: form.pickupStopId || undefined,
          dropoffStopId: form.dropoffStopId || undefined,
          effectiveDate: form.effectiveDate,
          feeAmount: fee,
        }),
      });
      onSaved();
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="New transport assignment"
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="assignment-form" isLoading={saving} disabled={activeRoutes.length === 0}>
            Create assignment
          </Button>
        </>
      }
    >
      <form id="assignment-form" onSubmit={submit} className="space-y-4">
        <ModalError message={error} />
        {activeRoutes.length === 0 ? (
          <Alert type="warning" title="No active routes">
            Create and activate a route before assigning students.
          </Alert>
        ) : (
          <>
            <StudentPicker selected={student} onSelect={setStudent} />
            <Select
              label="Route *"
              value={form.routeId}
              options={[
                { value: '', label: 'Select route' },
                ...activeRoutes.map((route) => ({ value: route.id, label: route.name })),
              ]}
              onChange={(event) =>
                setForm({ ...form, routeId: event.target.value, pickupStopId: '', dropoffStopId: '' })
              }
            />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Select
                label="Pickup stop"
                value={form.pickupStopId}
                options={[
                  { value: '', label: 'Not specified' },
                  ...stops.map((stop) => ({ value: stop.id, label: stop.name })),
                ]}
                onChange={(event) => setForm({ ...form, pickupStopId: event.target.value })}
              />
              <Select
                label="Drop-off stop"
                value={form.dropoffStopId}
                options={[
                  { value: '', label: 'Not specified' },
                  ...stops.map((stop) => ({ value: stop.id, label: stop.name })),
                ]}
                onChange={(event) => setForm({ ...form, dropoffStopId: event.target.value })}
              />
              <DateField
                label="Effective date *"
                required
                value={form.effectiveDate}
                onChange={(value) => setForm({ ...form, effectiveDate: value })}
              />
              <Input
                label="Transport fee"
                type="number"
                min={0}
                step="0.01"
                helperText={currencyHint(currency)}
                value={form.feeAmount}
                onChange={(event) => setForm({ ...form, feeAmount: event.target.value })}
              />
            </div>
          </>
        )}
      </form>
    </Modal>
  );
}

function TripModal({
  routes,
  vehicles,
  drivers,
  onClose,
  onSaved,
}: {
  routes: RouteRecord[];
  vehicles: Vehicle[];
  drivers: Driver[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    routeId: '',
    vehicleId: '',
    driverId: '',
    date: todayIso(),
    time: '07:00',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const blocked = routes.length === 0 || vehicles.length === 0 || drivers.length === 0;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.routeId || !form.vehicleId || !form.driverId) {
      setError('Select a route, vehicle and driver.');
      return;
    }
    if (!form.date) {
      setError('Choose the trip date.');
      return;
    }
    const departure = new Date(`${form.date}T${form.time || '07:00'}:00`);
    if (Number.isNaN(departure.getTime())) {
      setError('The departure date and time are not valid.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await apiFetch('/transport/trips', {
        method: 'POST',
        body: JSON.stringify({
          routeId: form.routeId,
          vehicleId: form.vehicleId,
          driverId: form.driverId,
          date: departure.toISOString(),
        }),
      });
      onSaved();
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Schedule trip"
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="trip-form" isLoading={saving} disabled={blocked}>
            Schedule trip
          </Button>
        </>
      }
    >
      <form id="trip-form" onSubmit={submit} className="space-y-4">
        <ModalError message={error} />
        {blocked ? (
          <Alert type="warning" title="Cannot schedule a trip yet">
            You need at least one active route, one serviceable vehicle and one active driver.
          </Alert>
        ) : (
          <>
            <Select
              label="Route *"
              value={form.routeId}
              options={[
                { value: '', label: 'Select route' },
                ...routes.map((route) => ({ value: route.id, label: route.name })),
              ]}
              onChange={(event) => setForm({ ...form, routeId: event.target.value })}
            />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Select
                label="Vehicle *"
                value={form.vehicleId}
                searchable={vehicles.length > 10}
                options={[
                  { value: '', label: 'Select vehicle' },
                  ...vehicles.map((vehicle) => ({
                    value: vehicle.id,
                    label: vehicle.registrationNumber,
                    description: `${vehicle.seatingCapacity} seats`,
                  })),
                ]}
                onChange={(event) => setForm({ ...form, vehicleId: event.target.value })}
              />
              <Select
                label="Driver *"
                value={form.driverId}
                searchable={drivers.length > 10}
                options={[
                  { value: '', label: 'Select driver' },
                  ...drivers.map((driver) => ({ value: driver.id, label: staffName(driver.staff) })),
                ]}
                onChange={(event) => setForm({ ...form, driverId: event.target.value })}
              />
              <DateField
                label="Trip date *"
                required
                value={form.date}
                onChange={(value) => setForm({ ...form, date: value })}
              />
              <Input
                label="Departure time"
                type="time"
                value={form.time}
                onChange={(event) => setForm({ ...form, time: event.target.value })}
              />
            </div>
          </>
        )}
      </form>
    </Modal>
  );
}

function MaintenanceModal({
  vehicles,
  currency,
  onClose,
  onSaved,
}: {
  vehicles: Vehicle[];
  currency: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    vehicleId: '',
    type: 'Scheduled service',
    scheduledDate: todayIso(),
    cost: '',
    provider: '',
    description: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.vehicleId) {
      setError('Select a vehicle.');
      return;
    }
    if (!form.type.trim()) {
      setError('Enter the maintenance type.');
      return;
    }
    if (!form.scheduledDate) {
      setError('Choose the scheduled date.');
      return;
    }
    const cost = form.cost.trim() ? Number(form.cost) : undefined;
    if (cost !== undefined && (!Number.isFinite(cost) || cost < 0)) {
      setError('Maintenance cost cannot be negative.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await apiFetch('/transport/maintenance', {
        method: 'POST',
        body: JSON.stringify({
          vehicleId: form.vehicleId,
          type: form.type.trim(),
          scheduledDate: form.scheduledDate,
          cost,
          provider: form.provider.trim() || undefined,
          description: form.description.trim() || undefined,
        }),
      });
      onSaved();
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Schedule vehicle maintenance"
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="maintenance-form" isLoading={saving} disabled={vehicles.length === 0}>
            Schedule maintenance
          </Button>
        </>
      }
    >
      <form id="maintenance-form" onSubmit={submit} className="space-y-4">
        <ModalError message={error} />
        {vehicles.length === 0 ? (
          <Alert type="warning" title="No vehicles">
            Register a vehicle before scheduling maintenance.
          </Alert>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Select
                label="Vehicle *"
                value={form.vehicleId}
                searchable={vehicles.length > 10}
                options={[
                  { value: '', label: 'Select vehicle' },
                  ...vehicles.map((vehicle) => ({
                    value: vehicle.id,
                    label: vehicle.registrationNumber,
                    description: `${vehicle.make ?? ''} ${vehicle.model ?? ''}`.trim() || undefined,
                  })),
                ]}
                onChange={(event) => setForm({ ...form, vehicleId: event.target.value })}
              />
              <Select
                label="Maintenance type *"
                value={form.type}
                options={MAINTENANCE_TYPES.map((type) => ({ value: type, label: type }))}
                onChange={(event) => setForm({ ...form, type: event.target.value })}
              />
              <DateField
                label="Scheduled date *"
                required
                value={form.scheduledDate}
                onChange={(value) => setForm({ ...form, scheduledDate: value })}
              />
              <Input
                label="Estimated cost"
                type="number"
                min={0}
                step="0.01"
                helperText={currencyHint(currency)}
                value={form.cost}
                onChange={(event) => setForm({ ...form, cost: event.target.value })}
              />
              <Input
                label="Provider / garage"
                value={form.provider}
                onChange={(event) => setForm({ ...form, provider: event.target.value })}
              />
            </div>
            <Textarea
              label="Description"
              rows={3}
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
            />
            <p className="text-xs text-muted-foreground">
              Scheduling maintenance marks the vehicle as in maintenance until the job is completed.
            </p>
          </>
        )}
      </form>
    </Modal>
  );
}

function FuelModal({
  vehicles,
  currency,
  onClose,
  onSaved,
}: {
  vehicles: Vehicle[];
  currency: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    vehicleId: '',
    date: todayIso(),
    fuelType: 'Petrol',
    quantity: '',
    unitPrice: '',
    supplier: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const quantity = Number(form.quantity || 0);
  const unitPrice = Number(form.unitPrice || 0);
  const total = Number.isFinite(quantity) && Number.isFinite(unitPrice) ? quantity * unitPrice : 0;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.vehicleId) {
      setError('Select a vehicle.');
      return;
    }
    if (!form.date) {
      setError('Choose the purchase date.');
      return;
    }
    if (!form.fuelType.trim()) {
      setError('Enter the fuel type.');
      return;
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setError('Quantity must be greater than zero.');
      return;
    }
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      setError('Unit price cannot be negative.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await apiFetch('/transport/fuel', {
        method: 'POST',
        body: JSON.stringify({
          vehicleId: form.vehicleId,
          date: form.date,
          fuelType: form.fuelType.trim(),
          quantity,
          unitPrice,
          supplier: form.supplier.trim() || undefined,
        }),
      });
      onSaved();
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Record fuel purchase"
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="fuel-form" isLoading={saving} disabled={vehicles.length === 0}>
            Record purchase
          </Button>
        </>
      }
    >
      <form id="fuel-form" onSubmit={submit} className="space-y-4">
        <ModalError message={error} />
        {vehicles.length === 0 ? (
          <Alert type="warning" title="No vehicles">
            Register a vehicle before recording fuel purchases.
          </Alert>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Select
                label="Vehicle *"
                value={form.vehicleId}
                searchable={vehicles.length > 10}
                options={[
                  { value: '', label: 'Select vehicle' },
                  ...vehicles.map((vehicle) => ({
                    value: vehicle.id,
                    label: vehicle.registrationNumber,
                    description: `${vehicle.make ?? ''} ${vehicle.model ?? ''}`.trim() || undefined,
                  })),
                ]}
                onChange={(event) => setForm({ ...form, vehicleId: event.target.value })}
              />
              <DateField
                label="Purchase date *"
                required
                value={form.date}
                onChange={(value) => setForm({ ...form, date: value })}
              />
              <Input
                label="Fuel type *"
                required
                value={form.fuelType}
                onChange={(event) => setForm({ ...form, fuelType: event.target.value })}
              />
              <Input
                label="Quantity (litres) *"
                type="number"
                min={0.01}
                step="0.01"
                required
                value={form.quantity}
                onChange={(event) => setForm({ ...form, quantity: event.target.value })}
              />
              <Input
                label="Unit price *"
                type="number"
                min={0}
                step="0.01"
                required
                helperText={currencyHint(currency)}
                value={form.unitPrice}
                onChange={(event) => setForm({ ...form, unitPrice: event.target.value })}
              />
              <Input
                label="Supplier"
                value={form.supplier}
                onChange={(event) => setForm({ ...form, supplier: event.target.value })}
              />
            </div>
            <p className="rounded-surface bg-muted p-3 text-sm font-medium text-foreground">
              Total cost: {money(total, currency)}
            </p>
          </>
        )}
      </form>
    </Modal>
  );
}
