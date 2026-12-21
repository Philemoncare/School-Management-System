'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Heart,
  Activity,
  AlertCircle,
  Users,
  Clock,
  Calendar,
  Clipboard,
  Plus,
  Loader2,
  Stethoscope,
  ShieldAlert,
  ArrowRight,
  PackageCheck,
  PackageX,
  CheckCircle2,
  ChevronRight,
  Sparkles,
  RefreshCw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useApi } from '@/hooks/use-api';
import { Badge } from '@/components/ui/badge';
import { format } from 'date-fns';

export default function HealthDashboard() {
  const api = useApi();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const fetchDashboard = async () => {
    try {
      const res = await api.get('/health/dashboard');
      setData(res);
    } catch (error) {
      console.error('Failed to fetch health dashboard', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchDashboard();
  }, [api]);

  const handleRefresh = () => {
    setRefreshing(true);
    fetchDashboard();
  };

  if (loading) {
    return (
      <div className="flex h-[70vh] flex-col items-center justify-center gap-3">
        <Loader2 className="h-8 w-8 animate-spin text-forest-700" />
        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
          Loading Health Command Center…
        </p>
      </div>
    );
  }

  const visitsTodayCount = data?.visitsToday || 0;
  const queueCount = data?.waitingInQueue || 0;
  const incidentsList = data?.recentIncidents || [];
  const appointmentsList = data?.upcomingAppointments || [];
  const suppliesList = data?.lowMedicalSupplies || [];

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      {/* Top Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-danger-700 bg-danger-50 border border-danger-200 px-2.5 py-0.5 rounded-full">
              <Heart className="w-3.5 h-3.5 fill-danger-500 text-danger-500" /> School Health & Triage
            </span>
            <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground bg-muted/60 px-2.5 py-0.5 rounded-full">
              <span className="w-2 h-2 rounded-full bg-success-500 animate-pulse" />
              Clinic Ops Live
            </span>
          </div>

          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
            School Health Dashboard
          </h1>
          <p className="mt-1 text-xs font-medium text-muted-foreground">
            Real-time student health triage, clinic visits, medical logs, and emergency incidents.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={refreshing}
            className="gap-2 font-bold"
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            Refresh
          </Button>

          <Link href="/health/clinic/queue">
            <Button variant="outline" className="gap-2 font-bold">
              <Clock className="w-4 h-4 text-forest-700" /> Clinic Queue
              {queueCount > 0 && (
                <Badge className="bg-forest-700 text-white font-black text-[10px] ml-1">
                  {queueCount}
                </Badge>
              )}
            </Button>
          </Link>

          <Link href="/health/visits/new">
            <Button className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-2 shadow-xs">
              <Stethoscope className="w-4 h-4" /> New Clinic Visit
            </Button>
          </Link>
        </div>
      </div>

      {/* KPI Cards Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Visits Today */}
        <Link
          href="/health/clinic/queue"
          className="group relative overflow-hidden rounded-2xl border border-border/80 bg-card p-5 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:border-forest-500/40 hover:shadow-md"
        >
          <div className="flex items-start justify-between">
            <div className="rounded-xl p-3 bg-forest-50 text-forest-700 transition-transform duration-200 group-hover:scale-110">
              <Activity className="w-5 h-5" />
            </div>
            <span className="rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Today
            </span>
          </div>
          <div className="mt-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Clinic Visits Today</p>
            <p className="mt-1 text-3xl font-black tracking-tight text-foreground">{visitsTodayCount}</p>
            <p className="mt-1 text-[11px] font-medium text-muted-foreground flex items-center gap-1">
              Logged patient consultations
            </p>
          </div>
        </Link>

        {/* Waiting in Queue */}
        <Link
          href="/health/clinic/queue"
          className="group relative overflow-hidden rounded-2xl border border-border/80 bg-card p-5 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:border-forest-500/40 hover:shadow-md"
        >
          <div className="flex items-start justify-between">
            <div className="rounded-xl p-3 bg-amber-50 text-amber-700 transition-transform duration-200 group-hover:scale-110">
              <Users className="w-5 h-5" />
            </div>
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-800">
              Triage
            </span>
          </div>
          <div className="mt-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Waiting in Queue</p>
            <p className="mt-1 text-3xl font-black tracking-tight text-foreground">{queueCount}</p>
            <p className="mt-1 text-[11px] font-medium text-muted-foreground flex items-center gap-1">
              {queueCount === 1 ? '1 student checked in' : `${queueCount} students checked in`}
            </p>
          </div>
        </Link>

        {/* Active Incidents */}
        <Link
          href="/health/incidents"
          className="group relative overflow-hidden rounded-2xl border border-border/80 bg-card p-5 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:border-danger-500/40 hover:shadow-md"
        >
          <div className="flex items-start justify-between">
            <div className="rounded-xl p-3 bg-danger-50 text-danger-700 transition-transform duration-200 group-hover:scale-110">
              <AlertCircle className="w-5 h-5" />
            </div>
            <span className="rounded-full border border-danger-200 bg-danger-50 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-danger-800">
              Incidents
            </span>
          </div>
          <div className="mt-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Active Health Incidents</p>
            <p className="mt-1 text-3xl font-black tracking-tight text-danger-600">{incidentsList.length}</p>
            <p className="mt-1 text-[11px] font-medium text-muted-foreground">
              Requires health staff attention
            </p>
          </div>
        </Link>

        {/* Supply Alerts */}
        <div className="group relative overflow-hidden rounded-2xl border border-border/80 bg-card p-5 shadow-2xs">
          <div className="flex items-start justify-between">
            <div className="rounded-xl p-3 bg-warning-50 text-warning-800 transition-transform duration-200 group-hover:scale-110">
              <Clipboard className="w-5 h-5" />
            </div>
            <span className="rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Inventory
            </span>
          </div>
          <div className="mt-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Medical Supply Alerts</p>
            <p className="mt-1 text-3xl font-black tracking-tight text-foreground">{suppliesList.length}</p>
            <p className="mt-1 text-[11px] font-medium text-muted-foreground">
              {suppliesList.length === 0 ? 'Supplies optimal' : 'Low inventory warnings'}
            </p>
          </div>
        </div>
      </div>

      {/* Main Grid Content */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column (2 Cols) */}
        <div className="lg:col-span-2 space-y-6">
          {/* Quick Flow Actions */}
          <div className="rounded-2xl border border-border/80 bg-card p-5 shadow-2xs space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-forest-600" /> Quick Health Actions
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <Link
                href="/health/visits/new"
                className="flex items-center gap-2.5 p-3 rounded-xl border border-forest-200 bg-forest-50/50 hover:bg-forest-100 transition-all font-bold text-xs text-forest-900"
              >
                <Stethoscope className="w-4 h-4 text-forest-700" />
                <span>Log New Visit</span>
              </Link>
              <Link
                href="/health/clinic/queue"
                className="flex items-center gap-2.5 p-3 rounded-xl border border-amber-200 bg-amber-50/50 hover:bg-amber-100 transition-all font-bold text-xs text-amber-900"
              >
                <Clock className="w-4 h-4 text-amber-700" />
                <span>View Triage Queue</span>
              </Link>
              <Link
                href="/health/incidents"
                className="flex items-center gap-2.5 p-3 rounded-xl border border-danger-200 bg-danger-50/50 hover:bg-danger-100 transition-all font-bold text-xs text-danger-900"
              >
                <ShieldAlert className="w-4 h-4 text-danger-700" />
                <span>Report Health Incident</span>
              </Link>
            </div>
          </div>

          {/* Health Incidents Section */}
          <div className="rounded-2xl border border-border bg-card shadow-2xs overflow-hidden">
            <div className="p-4 border-b border-border/60 flex items-center justify-between bg-muted/20">
              <h3 className="font-extrabold text-xs sm:text-sm text-foreground flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-danger-500" />
                Recent Health Incidents
              </h3>
              <Link href="/health/incidents" className="text-[11px] font-bold text-forest-700 hover:underline flex items-center gap-1">
                View All <ChevronRight size={12} />
              </Link>
            </div>

            <div className="p-4 space-y-3">
              {incidentsList.map((incident: any) => (
                <div key={incident.id} className="flex flex-col sm:flex-row justify-between items-start sm:items-center p-3.5 border border-border/60 rounded-xl bg-card hover:bg-muted/20 transition-colors gap-3">
                  <div>
                    <div className="font-bold text-sm text-foreground">
                      {incident.profile?.student?.firstName} {incident.profile?.student?.lastName}
                      {incident.profile?.student?.studentNumber && (
                        <span className="text-xs text-muted-foreground font-mono ml-2">({incident.profile.student.studentNumber})</span>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      <strong className="text-foreground">{incident.category}</strong> &bull; {incident.description}
                    </div>
                    <div className="text-[10px] font-semibold text-muted-foreground mt-1 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {format(new Date(incident.incidentDate), 'MMM d, yyyy • h:mm a')}
                    </div>
                  </div>

                  <Badge className={
                    incident.severity === 'CRITICAL' || incident.severity === 'SEVERE' || incident.severity === 'LIFE_THREATENING'
                      ? 'bg-danger-100 text-danger-800 border-danger-200 font-extrabold'
                      : incident.severity === 'MEDIUM'
                      ? 'bg-amber-100 text-amber-800 border-amber-200 font-extrabold'
                      : 'bg-muted text-muted-foreground font-extrabold'
                  }>
                    {incident.severity?.replace(/_/g, ' ')}
                  </Badge>
                </div>
              ))}

              {incidentsList.length === 0 && (
                <div className="py-12 text-center text-muted-foreground">
                  <CheckCircle2 className="mx-auto h-8 w-8 text-success-600/60 mb-2" />
                  <p className="text-xs font-bold uppercase tracking-wider">No active health incidents</p>
                  <p className="text-xs text-muted-foreground mt-0.5">All student safety and health logs are currently clear.</p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Sidebar */}
        <div className="space-y-6">
          {/* Upcoming Appointments */}
          <div className="rounded-2xl border border-border bg-card shadow-2xs overflow-hidden">
            <div className="p-4 border-b border-border/60 flex items-center justify-between bg-muted/20">
              <h3 className="font-extrabold text-xs sm:text-sm text-foreground flex items-center gap-2">
                <Calendar className="w-4 h-4 text-forest-700" />
                Upcoming Appointments
              </h3>
            </div>

            <div className="p-4 space-y-3">
              {appointmentsList.map((app: any) => (
                <div key={app.id} className="p-3 border border-border/60 rounded-xl bg-card space-y-1">
                  <div className="font-bold text-xs text-foreground">
                    {app.profile?.student?.firstName} {app.profile?.student?.lastName}
                  </div>
                  <div className="text-xs text-muted-foreground">{app.title}</div>
                  <div className="text-[10px] font-bold text-forest-700 flex items-center gap-1 pt-0.5">
                    <Clock className="w-3 h-3" /> {format(new Date(app.startTime), 'h:mm a')}
                  </div>
                </div>
              ))}

              {appointmentsList.length === 0 && (
                <div className="py-10 text-center text-muted-foreground">
                  <Calendar className="mx-auto h-7 w-7 text-muted-foreground/40 mb-2" />
                  <p className="text-xs font-bold uppercase tracking-wider">No appointments scheduled</p>
                </div>
              )}
            </div>
          </div>

          {/* Medical Supplies Monitor */}
          <div className="rounded-2xl border border-border bg-card shadow-2xs overflow-hidden">
            <div className="p-4 border-b border-border/60 flex items-center justify-between bg-muted/20">
              <h3 className="font-extrabold text-xs sm:text-sm text-foreground flex items-center gap-2">
                <Clipboard className="w-4 h-4 text-amber-600" />
                Medical Supplies Alert
              </h3>
            </div>

            <div className="p-4 space-y-3">
              {suppliesList.map((balance: any) => (
                <div key={balance.id} className="flex justify-between items-center p-3 border border-amber-200 bg-amber-50/40 rounded-xl">
                  <div>
                    <div className="font-bold text-xs text-foreground">{balance.item?.name}</div>
                    <div className="text-[11px] text-muted-foreground">{balance.location?.name || 'Clinic Stock'}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-black text-danger-600">{balance.onHand}</div>
                    <div className="text-[9px] font-bold uppercase text-danger-700">Stock Low</div>
                  </div>
                </div>
              ))}

              {suppliesList.length === 0 && (
                <div className="py-8 text-center text-muted-foreground">
                  <PackageCheck className="mx-auto h-7 w-7 text-success-600/60 mb-2" />
                  <p className="text-xs font-bold uppercase tracking-wider">All supplies sufficient</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Clinic first-aid and medical inventory levels are healthy.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
