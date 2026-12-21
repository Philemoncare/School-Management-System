'use client';

import { confirmAction, promptAction } from '@/components/ui/confirm-dialog';
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import {
  Building2,
  Search,
  Plus,
  Filter,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
  Loader2,
  CheckCircle,
  XCircle,
  Ban,
  RotateCcw,
  Globe,
  Users,
  Sparkles,
  Copy,
  Check,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { showFeedback } from '@/components/layout/global-feedback';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles, isPlatformOperator } from '@/lib/auth/roles';

const STATUSES = ['PENDING', 'ACTIVE', 'TRIAL', 'SUSPENDED', 'MAINTENANCE', 'EXPIRED', 'REJECTED', 'DEACTIVATED'];

const GHANA_REGIONS = [
  'Greater Accra',
  'Ashanti',
  'Central',
  'Eastern',
  'Western',
  'Western North',
  'Volta',
  'Oti',
  'Northern',
  'Savannah',
  'North East',
  'Upper East',
  'Upper West',
  'Bono',
  'Bono East',
  'Ahafo',
];

const GHANA_DISTRICTS: Record<string, string[]> = {
  'Greater Accra': [
    'Accra Metropolitan',
    'Tema Metropolitan',
    'Ga East Municipal',
    'Ga West Municipal',
    'Ga South Municipal',
    'Ga Central Municipal',
    'Ayawaso West Municipal',
    'Ayawaso East Municipal',
    'Ayawaso North Municipal',
    'Ayawaso Central Municipal',
    'La Dade Kotopon Municipal',
    'La Nkwantanang Madina Municipal',
    'Ledzokuku Municipal',
    'Krowor Municipal',
    'Adentan Municipal',
    'Ashaiman Municipal',
    'Kpone Katamanso Municipal',
    'Ningo Prampram',
    'Shai Osudoku',
    'Ada East',
    'Ada West',
    'Ablekuma West Municipal',
    'Ablekuma North Municipal',
    'Ablekuma Central Municipal',
    'Korle Klottey Municipal',
  ],
  'Ashanti': [
    'Kumasi Metropolitan',
    'Asokwa Municipal',
    'Oforikrom Municipal',
    'Kwadaso Municipal',
    'Suame Municipal',
    'Old Tafo Municipal',
    'Asante Akim Central Municipal',
    'Asante Akim North',
    'Asante Akim South',
    'Ejisu Municipal',
    'Juaben Municipal',
    'Obuasi Metropolitan',
    'Obuasi East',
    'Mampong Municipal',
    'Offinso Municipal',
    'Offinso North',
    'Bekwai Municipal',
    'Afigya Kwabre North',
    'Afigya Kwabre South',
    'Atwima Nwabiagya Municipal',
    'Atwima Kwanwoma',
    'Atwima Mponua',
    'Bosomtwe',
    'Ejura Sekyedumase Municipal',
    'Sekyere East',
    'Sekyere South',
    'Sekyere Central',
    'Sekyere Kumawu',
    'Ahafo Ano North Municipal',
    'Ahafo Ano South East',
    'Ahafo Ano South West',
    'Amansie West',
    'Amansie South',
    'Amansie Central',
    'Adansi North',
    'Adansi South',
    'Adansi Asokwa',
    'Kwabre East Municipal',
  ],
  'Central': [
    'Cape Coast Metropolitan',
    'Effutu Municipal (Winneba)',
    'Komenda Edina Eguafo Abirem Municipal',
    'Mfantseman Municipal',
    'Awutu Senya East Municipal (Kasoa)',
    'Awutu Senya West',
    'Agona West Municipal',
    'Agona East',
    'Asikuma Odoben Brakwa',
    'Ajumako Enyan Essiam',
    'Ekumfi',
    'Gomoa East',
    'Gomoa West',
    'Gomoa Central',
    'Abura Asebu Kwamankese',
    'Assin Central Municipal',
    'Assin North',
    'Assin South',
    'Upper Denkyira East Municipal',
    'Upper Denkyira West',
    'Twifo Atti Morkwa',
    'Twifo Hemang Lower Denkyira',
  ],
  'Eastern': [
    'New Juaben South Municipal (Koforidua)',
    'New Juaben North Municipal',
    'Abuakwa South Municipal (Kibi)',
    'Abuakwa North Municipal',
    'Nsawam Adoagyiri Municipal',
    'Akuapem North Municipal',
    'Akuapem South',
    'Okere',
    'Yilo Krobo Municipal',
    'Lower Manya Krobo Municipal',
    'Upper Manya Krobo',
    'Asuogyaman',
    'Birim Central Municipal (Akim Oda)',
    'Birim North',
    'Birim South',
    'Achiase',
    'Akyemansa',
    'Kwaebibirem Municipal',
    'Denkyembour',
    'Kwahu West Municipal (Nkawkaw)',
    'Kwahu South',
    'Kwahu East',
    'Kwahu Afram Plains North',
    'Kwahu Afram Plains South',
    'Suhum Municipal',
    'Ayensuano',
    'Atiwa East',
    'Atiwa West',
    'Fanteakwa North',
    'Fanteakwa South',
    'Upper West Akim',
    'West Akim Municipal',
  ],
  'Western': [
    'Sekondi Takoradi Metropolitan',
    'Effia Kwesimintsim Municipal',
    'Tarkwa Nsuaem Municipal',
    'Prestea Huni Valley Municipal',
    'Ahanta West Municipal',
    'Nzema East Municipal',
    'Ellembelle',
    'Jomoro Municipal',
    'Wassa Amenfi East Municipal',
    'Wassa Amenfi Central',
    'Wassa Amenfi West Municipal',
    'Wassa East',
    'Shama',
  ],
  'Western North': [
    'Sefwi Wiawso Municipal',
    'Bibiani Anhwiaso Bekwai Municipal',
    'Aowin Municipal',
    'Suaman',
    'Bodi',
    'Juaboso',
    'Bia East',
    'Bia West',
    'Sefwi Akontombra',
  ],
  'Volta': [
    'Ho Municipal',
    'Ho West',
    'Hohoe Municipal',
    'Kpando Municipal',
    'South Dayi',
    'North Dayi',
    'Afadjato South',
    'Adaklu',
    'Agotime Ziope',
    'Central Tongu',
    'North Tongu',
    'South Tongu',
    'Keta Municipal',
    'Anloga',
    'Ketu South Municipal',
    'Ketu North Municipal',
    'Akatsi South',
    'Akatsi North',
  ],
  'Oti': [
    'Nkwanta South Municipal',
    'Nkwanta North',
    'Kadjebi',
    'Jasikan',
    'Biakoye',
    'Kete Krachi (Krachi West)',
    'Krachi East Municipal',
    'Krachi Nchumuru',
    'Guan',
  ],
  'Northern': [
    'Tamale Metropolitan',
    'Sagnarigu Municipal',
    'Yendi Municipal',
    'Savelugu Municipal',
    'Nanton',
    'Tolon',
    'Kumbungu',
    'Karaga',
    'Gushegu Municipal',
    'Tatale Sanguli',
    'Zabzugu',
    'Nanumba North Municipal',
    'Nanumba South',
    'Mion',
    'Kpandai',
  ],
  'Savannah': [
    'Damongo (West Gonja Municipal)',
    'East Gonja Municipal',
    'Central Gonja',
    'North Gonja',
    'Bole',
    'Sawla Tuna Kalba',
    'North East Gonja',
  ],
  'North East': [
    'Nalerigu (East Mamprusi Municipal)',
    'West Mamprusi Municipal',
    'Mamprugu Moagduri',
    'Bunkpurugu Nakpanduri',
    'Yunyoo Nasuan',
    'Chereponi',
  ],
  'Upper East': [
    'Bolgatanga Municipal',
    'Bolgatanga East',
    'Bawku Municipal',
    'Bawku West',
    'Kassena Nankana Municipal',
    'Kassena Nankana West',
    'Builsa North Municipal',
    'Builsa South',
    'Pusiga',
    'Garu',
    'Tempane',
    'Nabdam',
    'Talensi',
  ],
  'Upper West': [
    'Wa Municipal',
    'Wa East',
    'Wa West',
    'Jirapa Municipal',
    'Lawra Municipal',
    'Nandom Municipal',
    'Sissala East Municipal',
    'Sissala West',
    'Nadowli Kaleo',
    'Daffiama Bussie Issa',
    'Lambussie Karni',
  ],
  'Bono': [
    'Sunyani Municipal',
    'Sunyani West',
    'Berekum East Municipal',
    'Berekum West',
    'Dormaa Central Municipal',
    'Dormaa East',
    'Dormaa West',
    'Wenchi Municipal',
    'Tain',
    'Banda',
    'Jaman South Municipal',
    'Jaman North',
  ],
  'Bono East': [
    'Techiman Municipal',
    'Techiman North',
    'Atebubu Amantin Municipal',
    'Kintampo North Municipal',
    'Kintampo South',
    'Nkoranza South Municipal',
    'Nkoranza North',
    'Pru East',
    'Pru West',
    'Sene East',
    'Sene West',
  ],
  'Ahafo': [
    'Goaso (Asunafo North Municipal)',
    'Asunafo South',
    'Asutifi North',
    'Asutifi South',
    'Tano North Municipal',
    'Tano South Municipal',
  ],
};

const SCHOOL_TYPE_OPTIONS = [
  'Basic School',
  'Primary School',
  'Junior High School',
  'Senior High School',
  'Creche & Nursery',
  'International School',
  'Combined / K-12',
  'Tertiary / Technical',
];

function generateAutoCode(name: string): string {
  if (!name.trim()) return '';
  const clean = name.trim().replace(/[^a-zA-Z0-9\s]/g, '');
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    const initials = words.map((w) => w[0]).join('').toUpperCase();
    return initials.length >= 3 ? initials : clean.slice(0, 4).toUpperCase();
  }
  return clean.slice(0, 6).toUpperCase();
}

const emptyProvision = {
  name: '',
  code: '',
  email: '',
  phone: '',
  address: '',
  region: 'Greater Accra',
  district: '',
  city: '',
  schoolType: 'Basic School',
  timezone: 'Africa/Accra',
  currency: 'GHS',
  adminFirstName: '',
  adminLastName: '',
  adminEmail: '',
  adminPassword: '',
  planId: '',
};

export default function SuperAdminSchools() {
  const { user, activeSchoolId } = useAuth();
  const canOperate = isPlatformOperator(collectUserRoles(user, activeSchoolId));
  const [data, setData] = useState<{ items: any[]; total: number }>({ items: [], total: 0 });
  const [filters, setFilters] = useState<any>({ statuses: [], regions: [], schoolTypes: [] });
  const [plans, setPlans] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [region, setRegion] = useState('');
  const [schoolType, setSchoolType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [page, setPage] = useState(1);
  const [provisionOpen, setProvisionOpen] = useState(false);
  const [provision, setProvision] = useState<any>(emptyProvision);
  const [isCodeTouched, setIsCodeTouched] = useState(false);
  const [isAdminEmailTouched, setIsAdminEmailTouched] = useState(false);
  const [modalError, setModalError] = useState('');
  const [saving, setSaving] = useState(false);
  const [tempPassword, setTempPassword] = useState('');
  const [provisionedAdmin, setProvisionedAdmin] = useState({ firstName: '', lastName: '', email: '' });
  const [copied, setCopied] = useState(false);
  const [actionBusy, setActionBusy] = useState('');
  const [approvalTarget, setApprovalTarget] = useState<any>(null);
  const [approvalPhone, setApprovalPhone] = useState('');
  const [approvalEmail, setApprovalEmail] = useState('');
  const [approvalBusy, setApprovalBusy] = useState(false);
  const [approvalError, setApprovalError] = useState('');
  const [reconcile, setReconcile] = useState<any>(null);
  const [reconcileBusy, setReconcileBusy] = useState(false);
  const take = 10;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialStatus = params.get('status');
    if (initialStatus && STATUSES.includes(initialStatus)) setStatusFilter(initialStatus);
    if (params.get('action') === 'provision') openProvisionModal();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    loadSchools();
  }, [debouncedSearch, statusFilter, region, schoolType, from, to, page]);

  useEffect(() => {
    Promise.all([
      apiFetch('/super-admin/schools/filters'),
      apiFetch('/super-admin/plans'),
    ])
      .then(([filterData, planData]) => {
        setFilters(filterData);
        setPlans(Array.isArray(planData) ? planData : []);
      })
      .catch(console.error);
  }, []);

  const openProvisionModal = () => {
    setProvision(emptyProvision);
    setIsCodeTouched(false);
    setIsAdminEmailTouched(false);
    setTempPassword('');
    setModalError('');
    setProvisionOpen(true);
  };

  const handleNameChange = (name: string) => {
    setProvision((prev: any) => ({
      ...prev,
      name,
      code: isCodeTouched ? prev.code : generateAutoCode(name),
    }));
  };

  const handleCodeChange = (code: string) => {
    setIsCodeTouched(true);
    setProvision((prev: any) => ({ ...prev, code: code.toUpperCase() }));
  };

  const handleSchoolEmailChange = (email: string) => {
    setProvision((prev: any) => ({
      ...prev,
      email,
      adminEmail: isAdminEmailTouched ? prev.adminEmail : email,
    }));
  };

  const handleAdminEmailChange = (adminEmail: string) => {
    setIsAdminEmailTouched(true);
    setProvision((prev: any) => ({ ...prev, adminEmail }));
  };

  async function loadSchools() {
    setLoading(true);
    setError('');
    try {
      const query = new URLSearchParams({
        skip: String((page - 1) * take),
        take: String(take),
        ...(debouncedSearch && { search: debouncedSearch }),
        ...(statusFilter && { status: statusFilter }),
        ...(region && { region }),
        ...(schoolType && { schoolType }),
        ...(from && { from }),
        ...(to && { to }),
      });
      setData(await apiFetch(`/super-admin/schools?${query}`));
    } catch (err: any) {
      setError(err.message || 'Unable to load schools');
    } finally {
      setLoading(false);
    }
  }

  async function provisionSchool() {
    setSaving(true);
    setModalError('');
    try {
      const result = await apiFetch('/super-admin/schools', {
        method: 'POST',
        body: JSON.stringify({
          ...provision,
          adminPassword: provision.adminPassword || undefined,
          planId: provision.planId || undefined,
          region: provision.region || undefined,
          district: provision.district || undefined,
          city: provision.city || undefined,
          schoolType: provision.schoolType || undefined,
        }),
      });
      setTempPassword(result.adminTemporaryPassword || '');
      if (result.adminTemporaryPassword) {
        // Keep the entered values on screen until the success panel is closed.
        setProvisionedAdmin({
          firstName: result.adminFirstName || provision.adminFirstName || '',
          lastName: result.adminLastName || provision.adminLastName || '',
          email: result.adminEmail || provision.adminEmail || '',
        });
      } else {
        setProvisionOpen(false);
        setProvision(emptyProvision);
      }
      setPage(1);
      await loadSchools();
    } catch (err: any) {
      setModalError(err.message || 'Unable to provision school');
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(school: any, status: string) {
    const isApproval = status === 'ACTIVE' && (school.status === 'PENDING' || school.status === 'REJECTED');
    let reason = '';
    if (status === 'SUSPENDED' || status === 'REJECTED') {
      const input = await promptAction({
        title: `Mark ${school.name} as ${status.toLowerCase()}?`,
        label: 'Reason',
        placeholder: `Reason for marking ${school.name} as ${status}`,
        required: true,
        minLength: 3,
        confirmLabel: status === 'SUSPENDED' ? 'Suspend school' : 'Reject school',
        variant: 'danger',
      });
      if (!input) return;
      reason = input;
    } else if (
      !(await confirmAction({
        title: isApproval ? `Approve ${school.name}?` : `Change ${school.name} status?`,
        description: isApproval
          ? 'The school admin will be notified by email and SMS.'
          : `Change ${school.name} status to ${status}?`,
        confirmLabel: isApproval ? 'Approve school' : `Mark as ${status.toLowerCase()}`,
        variant: isApproval ? 'primary' : 'danger',
      }))
    ) {
      return;
    }

    setActionBusy(school.id);
    setError('');
    setNotice('');
    try {
      const result: any = await apiFetch(`/super-admin/schools/${school.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status, reason: reason || undefined }),
      });
      if (isApproval && result?.approvalNotification) {
        const delivery = result.approvalNotification;
        const parts: string[] = [];
        if (delivery.emailSent) {
          parts.push(`email sent to ${delivery.emailSent} admin${delivery.emailSent === 1 ? '' : 's'}`);
        } else if (delivery.emailSkipped) {
          parts.push('no email address on file');
        } else {
          parts.push('email delivery failed');
        }
        if (delivery.smsSent) {
          parts.push(`SMS sent to ${delivery.smsSent} admin${delivery.smsSent === 1 ? '' : 's'}`);
        } else if (delivery.smsSkipped) {
          parts.push('no phone number on file for SMS');
        } else {
          parts.push('SMS delivery failed');
        }
        setNotice(`${school.name} is approved - ${parts.join('; ')}.`);
      } else {
        showFeedback('SUCCESS', `${school.name} status changed to ${status}.`, {
          title: 'School status updated',
        });
      }
      await loadSchools();
    } catch (err: any) {
      setError(err.message || 'Unable to update school status');
    } finally {
      setActionBusy('');
    }
  }

  async function openApproval(school: any) {
    setApprovalTarget(school);
    setApprovalPhone(school.phone || '');
    setApprovalEmail(school.email || '');
    setApprovalError('');
    try {
      const detail: any = await apiFetch(`/super-admin/schools/${school.id}`);
      const admin = (detail.memberships || []).find(
        (membership: any) => membership.status === 'ACTIVE' && membership.user?.isActive,
      );
      setApprovalEmail(admin?.user?.email || detail.email || '');
      setApprovalPhone(admin?.user?.phone || detail.phone || '');
    } catch {
      // The registry row already carries the school contact; keep it if the
      // detail request fails instead of blocking approval.
    }
  }

  async function approveSchool() {
    if (!approvalTarget) return;
    setApprovalBusy(true);
    setApprovalError('');
    setNotice('');
    try {
      const result: any = await apiFetch(
        `/super-admin/schools/${approvalTarget.id}/status`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'ACTIVE',
            phone: approvalPhone.trim() || undefined,
          }),
        },
      );

      const delivery = result?.approvalNotification;
      const parts: string[] = [];
      if (delivery) {
        parts.push(
          delivery.emailSent
            ? `email sent to ${delivery.emailSent} admin${delivery.emailSent === 1 ? '' : 's'}`
            : delivery.emailSkipped
              ? 'no email on file'
              : 'email delivery failed',
        );
        parts.push(
          delivery.smsSent
            ? `SMS sent to ${delivery.smsSent} admin${delivery.smsSent === 1 ? '' : 's'}`
            : delivery.smsSkipped
              ? 'no phone on file for SMS'
              : 'SMS delivery failed',
        );
      }

      setNotice(
        `${approvalTarget.name} is approved${parts.length ? ` - ${parts.join('; ')}` : ''}.`,
      );
      setApprovalTarget(null);
      await loadSchools();
    } catch (err: any) {
      setApprovalError(err.message || 'Unable to approve school');
    } finally {
      setApprovalBusy(false);
    }
  }

  function resetFilters() {
    setStatusFilter('');
    setRegion('');
    setSchoolType('');
    setFrom('');
    setTo('');
    setSearch('');
    setPage(1);
  }

  async function previewReconciliation() {
    setReconcileBusy(true);
    setError('');
    try {
      setReconcile(await apiFetch('/super-admin/schools/backfill-subscriptions', { method: 'POST' }));
    } catch (err: any) {
      setError(err.message || 'Unable to inspect trial subscriptions');
    } finally {
      setReconcileBusy(false);
    }
  }

  async function commitReconciliation() {
    setReconcileBusy(true);
    setError('');
    try {
      const result = await apiFetch('/super-admin/schools/backfill-subscriptions?dryRun=false', { method: 'POST' });
      setReconcile({ ...result, committed: true });
      await loadSchools();
    } catch (err: any) {
      setError(err.message || 'Unable to backfill trial subscriptions');
    } finally {
      setReconcileBusy(false);
    }
  }

  const copyPassword = () => {
    if (tempPassword) {
      navigator.clipboard.writeText(tempPassword);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Building2 className="w-4 h-4 text-forest-700" />
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-forest-800 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
              Global School Registry
            </span>
          </div>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
            Registered School Institutions
          </h1>
          <p className="mt-0.5 text-xs font-medium text-muted-foreground">
            Multi-tenant directory of onboarded schools, approval requests, and active plan entitlements.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canOperate && (
            <>
              <Button variant="outline" size="sm" onClick={previewReconciliation} disabled={reconcileBusy} className="gap-2 font-bold shadow-2xs">
                <RotateCcw size={14} /> Reconcile Trials
              </Button>
              <Button onClick={openProvisionModal} className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-2 shadow-xs">
                <Plus size={16} /> Provision School
              </Button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-3 rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-bold text-danger-700 shadow-2xs">
          <ShieldAlert size={16} className="mt-0.5 shrink-0" />
          <span className="min-w-0 flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            className="-mr-1 -mt-1 shrink-0 rounded-lg p-1 text-danger-600 transition-colors hover:bg-danger-100 hover:text-danger-800"
            aria-label="Dismiss error"
          >
            <XCircle size={15} />
          </button>
        </div>
      )}
      {notice && (
        <div className="flex items-start gap-3 rounded-2xl border border-success-200 bg-success-50 p-4 text-xs font-bold text-success-800 shadow-2xs">
          <CheckCircle size={16} className="mt-0.5 shrink-0 text-success-600" />
          <span className="min-w-0 flex-1">{notice}</span>
          <button
            type="button"
            onClick={() => setNotice('')}
            className="-mr-1 -mt-1 shrink-0 rounded-lg p-1 text-success-600 transition-colors hover:bg-success-100 hover:text-success-800"
            aria-label="Dismiss notice"
          >
            <XCircle size={15} />
          </button>
        </div>
      )}

      <div className="bg-card border border-warm-200/80 rounded-3xl shadow-xs overflow-hidden">
        {/* Search & Filter Control Bar */}
        <div className="p-4 sm:p-5 border-b border-warm-200/60 space-y-3 bg-muted/20">
          <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
            <div className="flex-1 bg-card border border-warm-200/80 px-4 py-2.5 rounded-2xl flex items-center shadow-2xs">
              <Search size={16} className="text-muted-foreground mr-2.5 shrink-0" />
              <input
                type="text"
                placeholder="Search by school name, code, slug, email, or phone..."
                className="bg-transparent border-none w-full focus:ring-0 text-xs font-bold outline-hidden text-foreground"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              />
            </div>
            <div className="w-full md:w-52">
              <select
                value={statusFilter}
                onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
                className="w-full h-11 rounded-2xl border border-warm-200/80 bg-card px-3 text-xs font-bold text-foreground outline-hidden focus:ring-2 focus:ring-forest-600 shadow-2xs"
              >
                <option value="">All Statuses</option>
                {STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
            </div>
            <Button variant="outline" onClick={() => setShowFilters((value) => !value)} className="gap-2 font-bold h-11 rounded-2xl">
              <Filter size={14} /> Filters
            </Button>
          </div>

          {showFilters && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 rounded-2xl border border-warm-200/80 bg-card p-4 shadow-2xs">
              <Select
                label="Region"
                value={region}
                placeholder="All regions"
                onChange={(e) => { setRegion(e.target.value); setPage(1); }}
                options={[{ value: '', label: 'All regions' }].concat((filters.regions || []).map((item: string) => ({ value: item, label: item })))}
              />
              <Select
                label="School Type"
                value={schoolType}
                placeholder="All types"
                onChange={(e) => { setSchoolType(e.target.value); setPage(1); }}
                options={[{ value: '', label: 'All types' }].concat((filters.schoolTypes || []).map((item: string) => ({ value: item, label: item })))}
              />
              <Input label="Created From" type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} />
              <Input label="Created To" type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} />
              <div className="flex items-end">
                <Button variant="ghost" onClick={resetFilters} className="w-full font-bold">Clear Filters</Button>
              </div>
            </div>
          )}
        </div>

        {/* Directory Table */}
        <div className="relative overflow-x-auto">
          {loading && (
            <div className="flex h-64 items-center justify-center gap-2 text-xs font-bold text-muted-foreground">
              <Loader2 className="animate-spin text-forest-700" size={24} /> Loading school registry…
            </div>
          )}

          {!loading && (
            <table className="min-w-full divide-y divide-warm-200/60">
              <thead className="bg-muted/30">
                <tr>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">School Identity</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Location & Type</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Status</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Plan Entitlement</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Active Usage</th>
                  <th className="px-5 py-4 text-right text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-warm-200/40">
                {data.items.map((school) => (
                  <tr key={school.id} className="hover:bg-muted/20 transition-colors">
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-forest-700 flex items-center justify-center font-black text-white text-xs shrink-0 shadow-2xs">
                          {school.name[0]}
                        </div>
                        <div className="min-w-0">
                          <Link href={`/super-admin/schools/${school.id}`} className="text-xs font-bold text-foreground hover:text-forest-700 truncate block">
                            {school.name}
                          </Link>
                          <p className="text-[10px] font-bold text-muted-foreground uppercase mt-0.5 truncate">
                            {school.code} &bull; {school.slug}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      <p className="text-xs font-bold text-foreground">{school.region || 'Ghana'}</p>
                      <p className="text-[10px] font-semibold text-muted-foreground uppercase">{school.schoolType || 'Basic School'}</p>
                    </td>
                    <td className="px-5 py-4"><StatusBadge status={school.status} /></td>
                    <td className="px-5 py-4">
                      <p className="text-xs font-bold text-foreground">{school.subscription?.plan?.name || 'No Plan'}</p>
                      <p className="text-[10px] font-semibold text-muted-foreground uppercase">{school.subscription?.status || 'INACTIVE'}</p>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                        <span className="bg-muted px-2 py-0.5 rounded-lg border border-warm-200/60">{school._count?.students || 0} Students</span>
                        <span className="bg-muted px-2 py-0.5 rounded-lg border border-warm-200/60">{school._count?.teachers || 0} Teachers</span>
                      </div>
                    </td>
                    <td className="px-5 py-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {canOperate && school.status === 'PENDING' && (
                          <>
                            <ActionButton title="Approve" onClick={() => openApproval(school)} busy={actionBusy === school.id} icon={<CheckCircle size={15} />} tone="success" />
                            <ActionButton title="Reject" onClick={() => changeStatus(school, 'REJECTED')} busy={actionBusy === school.id} icon={<XCircle size={15} />} tone="danger" />
                          </>
                        )}
                        {canOperate && ['ACTIVE', 'TRIAL'].includes(school.status) && (
                          <ActionButton title="Suspend" onClick={() => changeStatus(school, 'SUSPENDED')} busy={actionBusy === school.id} icon={<Ban size={15} />} tone="danger" />
                        )}
                        {canOperate && ['SUSPENDED', 'EXPIRED', 'REJECTED', 'DEACTIVATED', 'MAINTENANCE'].includes(school.status) && (
                          <ActionButton
                            title="Reactivate"
                            onClick={() =>
                              school.status === 'REJECTED'
                                ? openApproval(school)
                                : changeStatus(school, 'ACTIVE')
                            }
                            busy={actionBusy === school.id}
                            icon={<RotateCcw size={15} />}
                            tone="success"
                          />
                        )}
                        <Link href={`/super-admin/schools/${school.id}`} className="p-2 text-muted-foreground hover:text-forest-700 hover:bg-muted/60 rounded-xl transition-colors" title="Manage school">
                          <ExternalLink size={16} />
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {data.items.length === 0 && !loading && (
            <div className="py-16 text-center text-muted-foreground">
              <ShieldAlert className="mx-auto mb-2 text-muted-foreground/40" size={48} />
              <p className="text-xs font-bold uppercase tracking-wider">No registered schools match these criteria</p>
            </div>
          )}
        </div>

        {/* Footer Pagination */}
        <div className="p-4 bg-muted/20 border-t border-warm-200/80 flex items-center justify-between">
          <p className="text-xs font-bold text-muted-foreground">Showing {data.items.length} of {data.total} schools</p>
          <div className="flex gap-2">
            <button onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page === 1} className="p-2 bg-card border border-warm-200/80 rounded-xl disabled:opacity-30 shadow-2xs hover:bg-muted/40 transition-colors">
              <ChevronLeft size={16} />
            </button>
            <button onClick={() => setPage((value) => value + 1)} disabled={page * take >= data.total} className="p-2 bg-card border border-warm-200/80 rounded-xl disabled:opacity-30 shadow-2xs hover:bg-muted/40 transition-colors">
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>

      {/* Provision Modal */}
      {provisionOpen && (
        <Modal
          isOpen={provisionOpen}
          onClose={() => { setProvisionOpen(false); setTempPassword(''); setProvision(emptyProvision); }}
          title="Provision New School Workspace"
          size="xl"
          footerActions={
            tempPassword ? (
              <Button onClick={() => { setProvisionOpen(false); setTempPassword(''); setProvision(emptyProvision); }} className="bg-forest-700 hover:bg-forest-800 text-white font-bold">Done</Button>
            ) : (
              <>
                <Button variant="outline" onClick={() => { setProvisionOpen(false); setProvision(emptyProvision); }}>Cancel</Button>
                <Button
                  onClick={provisionSchool}
                  isLoading={saving}
                  disabled={!provision.name || !provision.code || !provision.adminEmail || !provision.adminFirstName || !provision.adminLastName}
                  className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-2 shadow-xs"
                >
                  <Plus size={16} /> Create School Workspace
                </Button>
              </>
            )
          }
        >
          {tempPassword ? (
            <div className="space-y-4 py-2">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 space-y-2">
                <p className="text-sm font-bold text-emerald-900 flex items-center gap-2">
                  <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" /> School Workspace Provisioned Successfully!
                </p>
                <p className="text-xs text-emerald-800 leading-relaxed">
                  The initial administrator account has been created for <strong>{provisionedAdmin.firstName} {provisionedAdmin.lastName}</strong> ({provisionedAdmin.email || 'administrator'}).
                  Share this temporary administrator password securely with the administrator.
                </p>
              </div>

              <div className="relative rounded-2xl border border-warm-200 bg-card p-4 font-mono text-base font-bold text-foreground flex items-center justify-between shadow-2xs">
                <span>{tempPassword}</span>
                <Button size="sm" variant="outline" onClick={copyPassword} className="gap-1.5 font-sans font-bold">
                  {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                  {copied ? 'Copied' : 'Copy'}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5 py-1">
              {modalError && (
                <div className="rounded-2xl border border-danger-200 bg-danger-50 p-3 text-xs font-bold text-danger-700 flex items-center gap-2 shadow-2xs">
                  <ShieldAlert className="w-4 h-4 shrink-0 text-danger-600" />
                  <span>{modalError}</span>
                </div>
              )}

              {/* Section 1: Institution Details */}
              <div className="rounded-2xl border border-warm-200/80 bg-muted/10 p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 border-b border-warm-200/50 pb-2">
                  <Building2 className="w-4 h-4 text-forest-700" />
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-foreground">1. Institution Profile</h4>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  <Input
                    label="School Name *"
                    value={provision.name}
                    placeholder="e.g. Achimota Senior High"
                    onChange={(e) => handleNameChange(e.target.value)}
                  />
                  <Input
                    label="School Code *"
                    value={provision.code}
                    placeholder="e.g. ACHIMOTA"
                    helperText="Auto-suggested from school name"
                    onChange={(e) => handleCodeChange(e.target.value)}
                  />
                  <Input
                    label="School Email"
                    type="email"
                    value={provision.email}
                    placeholder="info@achimota.edu.gh"
                    onChange={(e) => handleSchoolEmailChange(e.target.value)}
                  />
                  <Input
                    label="Phone Number"
                    value={provision.phone}
                    placeholder="+233 24 000 0000"
                    onChange={(e) => setProvision({ ...provision, phone: e.target.value })}
                  />
                </div>
              </div>

              {/* Section 2: Location & School Type */}
              <div className="rounded-2xl border border-warm-200/80 bg-muted/10 p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 border-b border-warm-200/50 pb-2">
                  <Globe className="w-4 h-4 text-forest-700" />
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-foreground">2. Location & School Type</h4>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  <Select
                    label="Region"
                    value={provision.region}
                    onChange={(e) => {
                      const r = e.target.value;
                      setProvision((prev: any) => ({
                        ...prev,
                        region: r,
                        district: GHANA_DISTRICTS[r]?.[0] || '',
                      }));
                    }}
                    options={GHANA_REGIONS.map((r) => ({ value: r, label: r }))}
                  />
                  <Select
                    label="District"
                    value={provision.district}
                    placeholder={provision.region ? "Select district" : "Select region first"}
                    onChange={(e) => setProvision((prev: any) => ({ ...prev, district: e.target.value }))}
                    options={
                      provision.region && GHANA_DISTRICTS[provision.region]
                        ? GHANA_DISTRICTS[provision.region].map((d) => ({ value: d, label: d }))
                        : [{ value: '', label: 'Select region first' }]
                    }
                    searchable
                  />
                  <Input
                    label="City / Town"
                    value={provision.city}
                    placeholder="e.g. Accra"
                    onChange={(e) => setProvision({ ...provision, city: e.target.value })}
                  />
                  <Select
                    label="School Type"
                    value={provision.schoolType}
                    onChange={(e) => setProvision({ ...provision, schoolType: e.target.value })}
                    options={SCHOOL_TYPE_OPTIONS.map((t) => ({ value: t, label: t }))}
                  />
                </div>
              </div>

              {/* Section 3: Initial Administrator Account */}
              <div className="rounded-2xl border border-warm-200/80 bg-muted/10 p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 border-b border-warm-200/50 pb-2">
                  <Users className="w-4 h-4 text-forest-700" />
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-foreground">3. Initial Administrator Account</h4>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  <Input
                    label="First Name *"
                    value={provision.adminFirstName}
                    placeholder="e.g. Kwame"
                    onChange={(e) => setProvision({ ...provision, adminFirstName: e.target.value })}
                  />
                  <Input
                    label="Last Name *"
                    value={provision.adminLastName}
                    placeholder="e.g. Appiah"
                    onChange={(e) => setProvision({ ...provision, adminLastName: e.target.value })}
                  />
                  <Input
                    label="Admin Email *"
                    type="email"
                    value={provision.adminEmail}
                    placeholder="admin@achimota.edu.gh"
                    helperText="Auto-filled from school email"
                    onChange={(e) => handleAdminEmailChange(e.target.value)}
                  />
                  <Input
                    label="Admin Password (optional)"
                    type="password"
                    value={provision.adminPassword}
                    placeholder="Leave blank for auto-generated password"
                    helperText="Leave blank for temporary password"
                    onChange={(e) => setProvision({ ...provision, adminPassword: e.target.value })}
                  />
                </div>
              </div>

              {/* Section 4: Initial Plan */}
              <div className="rounded-2xl border border-warm-200/80 bg-muted/10 p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 border-b border-warm-200/50 pb-2">
                  <Sparkles className="w-4 h-4 text-forest-700" />
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-foreground">4. Commercial Plan Entitlement</h4>
                </div>
                <Select
                  label="Initial Subscription Plan (optional)"
                  value={provision.planId}
                  placeholder="No plan (assign later)"
                  onChange={(e) => setProvision({ ...provision, planId: e.target.value })}
                  options={[{ value: '', label: 'No plan (assign later)' }].concat(
                    plans.filter((plan) => plan.status !== 'ARCHIVED').map((plan) => ({ value: plan.id, label: plan.name }))
                  )}
                />
              </div>
            </div>
          )}
        </Modal>
      )}

      {/* Reconcile Modal */}
      {reconcile && (
        <Modal
          isOpen={Boolean(reconcile)}
          onClose={() => setReconcile(null)}
          title={reconcile?.committed ? 'Trial Reconciliation Result' : 'Trial Subscriptions to Reconcile'}
          size="md"
          footerActions={
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={() => setReconcile(null)}>Close</Button>
              {!reconcile?.committed && reconcile?.candidates > 0 && (
                <Button onClick={commitReconciliation} disabled={reconcileBusy} className="bg-forest-700 text-white font-bold">
                  Create {reconcile.candidates} Subscription{reconcile.candidates === 1 ? '' : 's'}
                </Button>
              )}
            </div>
          }
        >
          <div className="space-y-4">
            <p className="text-xs font-medium text-muted-foreground">
              Schools marked TRIAL that own no subscription record will be assigned the active trial plan.
            </p>

            {reconcile?.committed ? (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-900">
                {reconcile.granted} created, {reconcile.skipped} skipped.
              </div>
            ) : (
              <div className="rounded-2xl border border-warm-200 bg-muted/30 px-4 py-3 text-xs font-bold text-foreground">
                {reconcile?.candidates ?? 0} school(s) pending a subscription
              </div>
            )}
          </div>
        </Modal>
      )}
      {/* Approval Modal */}
      {approvalTarget && (
        <Modal
          isOpen={Boolean(approvalTarget)}
          onClose={() => setApprovalTarget(null)}
          title={`Approve ${approvalTarget.name}`}
          size="md"
          footerActions={
            <>
              <Button variant="outline" onClick={() => setApprovalTarget(null)}>Cancel</Button>
              <Button
                variant="success"
                onClick={approveSchool}
                isLoading={approvalBusy}
                leftIcon={<CheckCircle size={16} />}
              >
                Approve &amp; notify
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            {approvalError && (
              <div className="rounded-2xl border border-danger-200 bg-danger-50 p-3.5 text-xs font-bold text-danger-700">
                {approvalError}
              </div>
            )}

            <p className="text-xs font-medium text-muted-foreground">
              Approval activates {approvalTarget.name}, starts the trial subscription, and
              notifies the school administrator by email and SMS.
            </p>

            <div className="space-y-2 rounded-2xl border border-warm-200/80 bg-muted/20 p-4 text-xs font-semibold">
              <div className="flex items-start justify-between gap-3">
                <span className="text-muted-foreground">Email</span>
                <span className={`text-right ${approvalEmail ? 'text-foreground' : 'text-amber-600'}`}>
                  {approvalEmail || 'No email on file'}
                </span>
              </div>
              <div className="flex items-start justify-between gap-3">
                <span className="text-muted-foreground">SMS</span>
                <span className={`text-right ${approvalPhone.trim() ? 'text-foreground' : 'text-amber-600'}`}>
                  {approvalPhone.trim() || 'No phone on file'}
                </span>
              </div>
            </div>

            <Input
              label="Phone number for SMS"
              value={approvalPhone}
              onChange={(e) => setApprovalPhone(e.target.value)}
              placeholder="+233 24 000 0000"
              helperText="Used for the approval SMS and saved to the school when changed."
            />

            {!approvalEmail && (
              <p className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-800">
                No email address is on file. Add one under Manage school if the administrator
                should receive the approval by email.
              </p>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}

function ActionButton({ title, onClick, busy, icon, tone }: any) {
  return (
    <button
      title={title}
      onClick={onClick}
      disabled={busy}
      className={`p-2 rounded-xl transition-colors disabled:opacity-40 ${tone === 'danger' ? 'text-danger-600 hover:bg-danger-50' : 'text-emerald-700 hover:bg-emerald-50'}`}
    >
      {busy ? <Loader2 size={15} className="animate-spin" /> : icon}
    </button>
  );
}

function StatusBadge({ status }: any) {
  const styles: any = {
    PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
    ACTIVE: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    TRIAL: 'bg-forest-50 text-forest-800 border-forest-200',
    SUSPENDED: 'bg-terracotta-50 text-terracotta-800 border-terracotta-200',
    EXPIRED: 'bg-danger-50 text-danger-800 border-danger-200',
    MAINTENANCE: 'bg-amber-50 text-amber-800 border-amber-200',
    REJECTED: 'bg-danger-50 text-danger-800 border-danger-200',
    DEACTIVATED: 'bg-muted text-muted-foreground border-warm-200',
  };
  return (
    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${styles[status] || 'bg-muted text-muted-foreground'}`}>
      {status}
    </span>
  );
}
