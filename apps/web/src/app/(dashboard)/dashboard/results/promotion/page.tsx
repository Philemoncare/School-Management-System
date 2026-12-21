'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { Input, Select } from '@/components/ui/input';
import { SkeletonTable } from '@/components/ui/loading-state';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { SearchField } from '@/components/ui/search-field';
import { Textarea } from '@/components/ui/textarea';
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
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  GraduationCap,
  History,
  RefreshCw,
  Settings2,
} from 'lucide-react';

const PAGE_SIZE = 10;

type PromotionOutcome =
  | 'PROMOTED'
  | 'REPEATED'
  | 'GRADUATED'
  | 'WITHDRAWN'
  | 'TRANSFERRED'
  | 'PENDING_REVIEW';

const OUTCOMES: Array<{
  value: PromotionOutcome;
  label: string;
  description: string;
  requiresClass: boolean;
  requiresReason: boolean;
}> = [
  {
    value: 'PROMOTED',
    label: 'Promote',
    description: 'Close the current enrollment as promoted and create an active enrollment in the next class.',
    requiresClass: true,
    requiresReason: false,
  },
  {
    value: 'REPEATED',
    label: 'Repeat',
    description: 'Close the current enrollment as completed and re-enroll the student in the same class next year.',
    requiresClass: true,
    requiresReason: true,
  },
  {
    value: 'GRADUATED',
    label: 'Graduate',
    description: 'Close the final-class enrollment as completed and mark the student graduated.',
    requiresClass: false,
    requiresReason: false,
  },
  {
    value: 'WITHDRAWN',
    label: 'Withdraw',
    description: 'Close the enrollment and mark the student withdrawn. A reason is required.',
    requiresClass: false,
    requiresReason: true,
  },
  {
    value: 'TRANSFERRED',
    label: 'Transfer out',
    description: 'Close the enrollment and mark the student transferred to another school. A reason is required.',
    requiresClass: false,
    requiresReason: true,
  },
  {
    value: 'PENDING_REVIEW',
    label: 'Pending review',
    description: 'Record that this student needs manual review without changing the enrollment yet.',
    requiresClass: false,
    requiresReason: true,
  },
];

const OUTCOME_LABELS: Record<string, string> = OUTCOMES.reduce(
  (acc, item) => ({ ...acc, [item.value]: item.label }),
  {} as Record<string, string>,
);

interface NamedRef {
  id: string;
  name: string;
}

interface YearRef extends NamedRef {
  isCurrent?: boolean;
  status?: string;
}

interface ClassRef extends NamedRef {
  level?: number;
  isActive?: boolean;
}

interface OutcomeEvaluation {
  eligible: boolean;
  errors: string[];
  warnings: string[];
  toClassId: string | null;
  toSectionId: string | null;
}

interface Candidate {
  enrollmentId: string;
  studentId: string;
  studentName: string;
  studentNumber: string | null;
  studentStatus: string | null;
  academicYearId: string;
  classId: string;
  className: string;
  sectionId: string | null;
  sectionName: string | null;
  reportCard: {
    id: string;
    status: string;
    averagePercentage: number | null;
    promotionStatus: string | null;
    isIncomplete: boolean;
    termId: string | null;
  } | null;
  suggestedClassId: string | null;
  suggestedClassName: string | null;
  isFinalClass: boolean;
  destinationEnrollment: {
    id: string;
    status: string;
    classId: string;
    className: string | null;
  } | null;
  existingPromotion: {
    id: string;
    outcome: PromotionOutcome;
    status: string;
    reason: string | null;
    toAcademicYearId: string;
    processedAt: string | null;
  } | null;
  eligibility: {
    status: 'ELIGIBLE' | 'BLOCKED' | 'PENDING' | 'ALREADY_PROCESSED';
    eligible: boolean;
    recommendedOutcome: PromotionOutcome;
    blockers: string[];
    warnings: string[];
    byOutcome: Record<string, OutcomeEvaluation>;
  };
}

interface PromotionPreview {
  fromYear: { id: string; name: string; status: string };
  toYear: { id: string; name: string; status: string };
  fromClass: { id: string; name: string; level: number };
  toClass: { id: string; name: string; level: number } | null;
  policy: {
    id: string | null;
    name: string;
    description: string | null;
    minimumAverage: number | null;
    requirePublishedReportCard: boolean;
    allowIncompleteRecords: boolean;
    allowNotPromotedOverride: boolean;
  };
  classes: Array<{ id: string; name: string; level: number; isActive: boolean }>;
  students: Candidate[];
  summary: {
    total: number;
    eligible: number;
    blocked: number;
    pending: number;
    alreadyProcessed: number;
  };
}

interface PolicyData {
  policy: {
    id: string;
    name: string;
    description: string | null;
    isActive: boolean;
    createdAt: string;
    updatedAt: string;
  } | null;
  config: {
    minimumAverage: number | null;
    requirePublishedReportCard: boolean;
    allowIncompleteRecords: boolean;
    allowNotPromotedOverride: boolean;
  };
  rules: Array<{ id: string; criterion: string; value: string }>;
}

interface PromotionRecord {
  id: string;
  studentId: string;
  studentName: string;
  studentNumber: string | null;
  fromAcademicYearName: string | null;
  toAcademicYearName: string | null;
  fromClassName: string | null;
  fromSectionName: string | null;
  toClassName: string | null;
  toSectionName: string | null;
  outcome: PromotionOutcome;
  status: string;
  reason: string | null;
  averagePercentage: number | null;
  processedAt: string | null;
  createdAt: string;
}

interface BulkResult {
  total: number;
  promoted: number;
  repeated: number;
  graduated: number;
  withdrawn: number;
  transferred: number;
  pending: number;
  excluded: Array<{
    studentId: string;
    studentName: string | null;
    outcome: PromotionOutcome;
    reasons: string[];
    codes: string[];
  }>;
}

function outcomeLabel(outcome?: string | null) {
  if (!outcome) return '-';
  return OUTCOME_LABELS[outcome] || outcome.replace(/_/g, ' ').toLowerCase();
}

function outcomeMeta(outcome: PromotionOutcome) {
  return OUTCOMES.find((item) => item.value === outcome) || OUTCOMES[0];
}

function eligibilityTone(status: Candidate['eligibility']['status']) {
  switch (status) {
    case 'ELIGIBLE':
      return 'border-success-200 bg-success-50 text-success-800';
    case 'PENDING':
      return 'border-warning-200 bg-warning-50 text-warning-800';
    case 'ALREADY_PROCESSED':
      return 'border-info-200 bg-info-50 text-info-800';
    default:
      return 'border-danger-200 bg-danger-50 text-danger-800';
  }
}

function eligibilityLabel(status: Candidate['eligibility']['status']) {
  switch (status) {
    case 'ELIGIBLE':
      return 'Eligible';
    case 'PENDING':
      return 'Pending review';
    case 'ALREADY_PROCESSED':
      return 'Already processed';
    default:
      return 'Blocked';
  }
}

function totalForOutcome(result: BulkResult) {
  return (
    result.promoted +
    result.repeated +
    result.graduated +
    result.withdrawn +
    result.transferred +
    result.pending
  );
}

export default function StudentPromotionPage() {
  const { activeSchoolId } = useAuth();
  const router = useRouter();

  const [years, setYears] = useState<YearRef[]>([]);
  const [classes, setClasses] = useState<ClassRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [fromYearId, setFromYearId] = useState('');
  const [fromClassId, setFromClassId] = useState('');
  const [toYearId, setToYearId] = useState('');
  const [toClassId, setToClassId] = useState('');
  const [toSectionId, setToSectionId] = useState('');
  const [scopeSections, setScopeSections] = useState<NamedRef[]>([]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [preview, setPreview] = useState<PromotionPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [previewVersion, setPreviewVersion] = useState(0);

  const [policyData, setPolicyData] = useState<PolicyData | null>(null);
  const [policyModalOpen, setPolicyModalOpen] = useState(false);
  const [policySaving, setPolicySaving] = useState(false);
  const [policyError, setPolicyError] = useState('');
  const [policyDraft, setPolicyDraft] = useState({
    name: '',
    description: '',
    minimumAverage: '',
    requirePublishedReportCard: true,
    allowIncompleteRecords: false,
    allowNotPromotedOverride: false,
  });

  const [records, setRecords] = useState<PromotionRecord[]>([]);
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [recordsError, setRecordsError] = useState('');
  const [recordsVersion, setRecordsVersion] = useState(0);
  const [historyOutcome, setHistoryOutcome] = useState('');
  const [historyStatus, setHistoryStatus] = useState('');

  const [actionCandidate, setActionCandidate] = useState<Candidate | null>(null);
  const [outcome, setOutcome] = useState<PromotionOutcome>('PROMOTED');
  const [destClassId, setDestClassId] = useState('');
  const [destSectionId, setDestSectionId] = useState('');
  const [modalSections, setModalSections] = useState<NamedRef[]>([]);
  const [reason, setReason] = useState('');
  const [actionSaving, setActionSaving] = useState(false);
  const [actionError, setActionError] = useState('');

  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkResult, setBulkResult] = useState<BulkResult | null>(null);

  const refreshAll = useCallback(() => {
    setPreviewVersion((value) => value + 1);
    setRecordsVersion((value) => value + 1);
  }, []);

  const loadLookups = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [yearData, classData, policyRes] = await Promise.all([
        apiFetch('/academic-years'),
        apiFetch('/classes'),
        apiFetch('/promotions/policy').catch(() => null),
      ]);
      const yearList: any[] = Array.isArray(yearData) ? yearData : [];
      setYears(
        yearList.map((year) => ({
          id: year.id,
          name: year.name,
          isCurrent: Boolean(year.isCurrent),
          status: year.status,
        })),
      );
      setClasses(
        (Array.isArray(classData) ? classData : []).map((item: any) => ({
          id: item.id,
          name: item.name,
          level: item.level,
          isActive: item.isActive !== false,
        })),
      );
      if (policyRes) setPolicyData(policyRes as PolicyData);
      setFromYearId((current) => {
        if (current) return current;
        const preferred = yearList.find((year) => year.isCurrent) || yearList[0];
        return preferred?.id || '';
      });
      setToYearId((current) => {
        if (current) return current;
        const preferred =
          yearList.find(
            (year) =>
              !year.isCurrent &&
              !['COMPLETED', 'ARCHIVED'].includes(String(year.status || '').toUpperCase()),
          ) || yearList.find((year) => !year.isCurrent) || yearList[1];
        return preferred?.id || '';
      });
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeSchoolId) return;
    void loadLookups();
  }, [activeSchoolId, loadLookups]);

  useEffect(() => {
    setScopeSections([]);
    setToSectionId('');
    if (!toClassId) return;
    let cancelled = false;
    apiFetch(`/sections/by-class/${toClassId}`)
      .then((data: any) => {
        if (cancelled) return;
        setScopeSections(
          (Array.isArray(data) ? data : [])
            .filter((section: any) => section.isActive !== false)
            .map((section: any) => ({ id: section.id, name: section.name })),
        );
      })
      .catch(() => {
        if (!cancelled) setScopeSections([]);
      });
    return () => {
      cancelled = true;
    };
  }, [toClassId]);

  useEffect(() => {
    if (!activeSchoolId || !fromYearId || !fromClassId || !toYearId || fromYearId === toYearId) {
      setPreview(null);
      setPreviewError('');
      setPreviewLoading(false);
      return;
    }
    const controller = new AbortController();
    setPreviewLoading(true);
    setPreviewError('');
    const params = new URLSearchParams({
      fromAcademicYearId: fromYearId,
      toAcademicYearId: toYearId,
      fromClassId,
    });
    if (toClassId) params.set('toClassId', toClassId);
    if (toClassId && toSectionId) params.set('toSectionId', toSectionId);
    apiFetch(`/promotions/preview?${params.toString()}`, { signal: controller.signal })
      .then((data: any) => {
        setPreview(data as PromotionPreview);
      })
      .catch((err) => {
        if ((err as any)?.name === 'AbortError') return;
        setPreview(null);
        setPreviewError(ApiError.getStandardErrorMessage(err));
      })
      .finally(() => {
        setPreviewLoading(false);
      });
    return () => controller.abort();
  }, [
    activeSchoolId,
    fromYearId,
    fromClassId,
    toYearId,
    toClassId,
    toSectionId,
    previewVersion,
  ]);

  useEffect(() => {
    if (!activeSchoolId) return;
    let cancelled = false;
    setRecordsLoading(true);
    setRecordsError('');
    const params = new URLSearchParams();
    if (fromYearId) params.set('fromAcademicYearId', fromYearId);
    if (toYearId) params.set('toAcademicYearId', toYearId);
    if (historyOutcome) params.set('outcome', historyOutcome);
    if (historyStatus) params.set('status', historyStatus);
    apiFetch(`/promotions/records${params.toString() ? `?${params.toString()}` : ''}`)
      .then((data: any) => {
        if (!cancelled) setRecords(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        if (!cancelled) {
          setRecords([]);
          setRecordsError(ApiError.getStandardErrorMessage(err));
        }
      })
      .finally(() => {
        if (!cancelled) setRecordsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    activeSchoolId,
    fromYearId,
    toYearId,
    historyOutcome,
    historyStatus,
    recordsVersion,
  ]);

  useEffect(() => {
    setPage(1);
  }, [fromYearId, fromClassId, toYearId, toClassId, toSectionId, search]);

  useEffect(() => {
    if (!actionCandidate || !destClassId) {
      setModalSections([]);
      return;
    }
    let cancelled = false;
    apiFetch(`/sections/by-class/${destClassId}`)
      .then((data: any) => {
        if (cancelled) return;
        setModalSections(
          (Array.isArray(data) ? data : [])
            .filter((section: any) => section.isActive !== false)
            .map((section: any) => ({ id: section.id, name: section.name })),
        );
      })
      .catch(() => {
        if (!cancelled) setModalSections([]);
      });
    return () => {
      cancelled = true;
    };
  }, [actionCandidate, destClassId]);

  const destinationReady = Boolean(
    fromYearId && fromClassId && toYearId && toYearId !== fromYearId,
  );

  const filteredCandidates = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = preview?.students || [];
    if (!term) return list;
    return list.filter((candidate) =>
      [candidate.studentName, candidate.studentNumber, candidate.className, candidate.sectionName]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term)),
    );
  }, [preview, search]);

  const paged = useMemo(
    () => filteredCandidates.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredCandidates, page],
  );

  const eligibleCandidates = useMemo(
    () => (preview?.students || []).filter((candidate) => candidate.eligibility.status === 'ELIGIBLE'),
    [preview],
  );

  const bulkOutcomeCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const candidate of eligibleCandidates) {
      const recommended = candidate.eligibility.recommendedOutcome;
      counts[recommended] = (counts[recommended] || 0) + 1;
    }
    return counts;
  }, [eligibleCandidates]);

  const skippedCandidates = useMemo(
    () =>
      (preview?.students || []).filter(
        (candidate) => candidate.eligibility.status !== 'ELIGIBLE',
      ),
    [preview],
  );

  const destinationLabel = useMemo(() => {
    const year = years.find((item) => item.id === toYearId)?.name || 'year';
    const klass = classes.find((item) => item.id === toClassId)?.name;
    const section = scopeSections.find((item) => item.id === toSectionId)?.name;
    if (!klass) return `${year} (auto class progression)`;
    return `${klass}${section ? ` · ${section}` : ''} · ${year}`;
  }, [years, classes, scopeSections, toYearId, toClassId, toSectionId]);

  const activePolicy =
    preview?.policy ||
    (policyData
      ? {
          id: policyData.policy?.id ?? null,
          name: policyData.policy?.name || 'Default promotion policy',
          description: policyData.policy?.description ?? null,
          ...policyData.config,
        }
      : null);

  function openAction(candidate: Candidate) {
    const recommended = candidate.eligibility.recommendedOutcome;
    const meta = outcomeMeta(recommended);
    const recommendedClass = meta.requiresClass
      ? toClassId && classes.some((item) => item.id === toClassId)
        ? toClassId
        : candidate.suggestedClassId || candidate.classId
      : '';
    const recommendedSection =
      toClassId && toSectionId && recommendedClass === toClassId ? toSectionId : '';
    setActionCandidate(candidate);
    setOutcome(recommended);
    setDestClassId(recommendedClass || '');
    setDestSectionId(recommendedSection);
    setReason('');
    setActionError('');
  }

  function closeAction() {
    if (actionSaving) return;
    setActionCandidate(null);
    setActionError('');
  }

  function handleOutcomeChange(nextOutcome: PromotionOutcome) {
    if (!actionCandidate) return;
    setOutcome(nextOutcome);
    setActionError('');
    const meta = outcomeMeta(nextOutcome);
    if (!meta.requiresClass) {
      setDestClassId('');
      setDestSectionId('');
      return;
    }
    if (nextOutcome === 'REPEATED') {
      setDestClassId(actionCandidate.classId);
      setDestSectionId(actionCandidate.sectionId || '');
      return;
    }
    const nextClass =
      (toClassId && classes.some((item) => item.id === toClassId) ? toClassId : null) ||
      actionCandidate.suggestedClassId ||
      '';
    setDestClassId(nextClass);
    setDestSectionId(
      toClassId && toSectionId && nextClass === toClassId ? toSectionId : '',
    );
  }

  async function submitAction() {
    if (!actionCandidate || actionSaving) return;
    const meta = outcomeMeta(outcome);
    if (meta.requiresClass && !destClassId) {
      setActionError('Select a destination class for this outcome.');
      return;
    }
    if (meta.requiresReason && !reason.trim()) {
      setActionError('A reason is required for this outcome.');
      return;
    }
    setActionSaving(true);
    setActionError('');
    try {
      const routeClassId = meta.requiresClass ? destClassId : fromClassId;
      await apiFetch(`/classes/${routeClassId}/promote`, {
        method: 'POST',
        body: JSON.stringify({
          studentId: actionCandidate.studentId,
          fromAcademicYearId: fromYearId,
          toAcademicYearId: toYearId,
          outcome,
          ...(meta.requiresClass
            ? {
                toClassId: destClassId,
                ...(destSectionId ? { toSectionId: destSectionId } : {}),
              }
            : {}),
          ...(reason.trim() ? { reason: reason.trim() } : {}),
        }),
      });
      showFeedback(
        'SUCCESS',
        `${actionCandidate.studentName} recorded as ${outcomeLabel(outcome).toLowerCase()}.`,
      );
      setActionCandidate(null);
      refreshAll();
    } catch (err) {
      setActionError(ApiError.getStandardErrorMessage(err));
    } finally {
      setActionSaving(false);
    }
  }

  async function promoteEligible() {
    if (bulkRunning || eligibleCandidates.length === 0) return;
    setBulkRunning(true);
    setBulkResult(null);
    try {
      const entries = eligibleCandidates.map((candidate) => {
        const recommended = candidate.eligibility.recommendedOutcome;
        const evaluation = candidate.eligibility.byOutcome?.[recommended];
        const meta = outcomeMeta(recommended);
        const targetClass =
          evaluation?.toClassId ||
          (recommended === 'PROMOTED'
            ? candidate.suggestedClassId || (toClassId || null)
            : recommended === 'REPEATED'
              ? candidate.classId
              : null);
        const targetSection = evaluation?.toSectionId || null;
        return {
          studentId: candidate.studentId,
          fromAcademicYearId: fromYearId,
          toAcademicYearId: toYearId,
          outcome: recommended,
          ...(meta.requiresClass && targetClass ? { toClassId: targetClass } : {}),
          ...(meta.requiresClass && targetSection ? { toSectionId: targetSection } : {}),
        };
      });
      const response: any = await apiFetch('/classes/promote-bulk', {
        method: 'POST',
        body: JSON.stringify({ students: entries }),
      });
      const result = response as BulkResult;
      const processed = totalForOutcome(result);
      const excluded = result.excluded?.length || 0;
      showFeedback(
        excluded > 0 ? 'WARNING' : 'SUCCESS',
        `${processed} student${processed === 1 ? '' : 's'} processed${
          excluded ? `, ${excluded} excluded` : ''
        }.`,
      );
      setBulkResult(result);
      setBulkOpen(false);
      refreshAll();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
      setBulkOpen(false);
    } finally {
      setBulkRunning(false);
    }
  }

  function openPolicyModal() {
    const config = policyData?.config || activePolicy;
    setPolicyDraft({
      name: policyData?.policy?.name || activePolicy?.name || 'Default promotion policy',
      description: policyData?.policy?.description || activePolicy?.description || '',
      minimumAverage:
        config?.minimumAverage == null ? '' : String(config.minimumAverage),
      requirePublishedReportCard: config?.requirePublishedReportCard ?? true,
      allowIncompleteRecords: config?.allowIncompleteRecords ?? false,
      allowNotPromotedOverride: config?.allowNotPromotedOverride ?? false,
    });
    setPolicyError('');
    setPolicyModalOpen(true);
  }

  async function savePolicy() {
    if (policySaving) return;
    const minimumRaw = policyDraft.minimumAverage.trim();
    const minimum = minimumRaw === '' ? null : Number(minimumRaw);
    if (minimum !== null && (!Number.isFinite(minimum) || minimum < 0 || minimum > 100)) {
      setPolicyError('Minimum average must be a number between 0 and 100, or left blank.');
      return;
    }
    setPolicySaving(true);
    setPolicyError('');
    try {
      const updated = await apiFetch('/promotions/policy', {
        method: 'PUT',
        body: JSON.stringify({
          name: policyDraft.name.trim() || 'Default promotion policy',
          description: policyDraft.description.trim(),
          minimumAverage: minimum,
          requirePublishedReportCard: policyDraft.requirePublishedReportCard,
          allowIncompleteRecords: policyDraft.allowIncompleteRecords,
          allowNotPromotedOverride: policyDraft.allowNotPromotedOverride,
        }),
      });
      setPolicyData(updated as PolicyData);
      showFeedback('SUCCESS', 'Promotion policy updated.');
      setPolicyModalOpen(false);
      refreshAll();
    } catch (err) {
      setPolicyError(ApiError.getStandardErrorMessage(err));
    } finally {
      setPolicySaving(false);
    }
  }

  const selectedOutcomeMeta = outcomeMeta(outcome);
  const selectedCandidateOutcome = actionCandidate?.eligibility.byOutcome?.[outcome];
  const actionBlockedByPreview =
    Boolean(selectedCandidateOutcome && !selectedCandidateOutcome.eligible) &&
    outcome !== 'PROMOTED' &&
    outcome !== 'REPEATED';
  const actionAlreadyComplete =
    actionCandidate?.existingPromotion?.status === 'COMPLETED';

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academic"
        title="Student promotion"
        description="Review academic eligibility, then promote, repeat, graduate, withdraw, transfer or hold students for review. Every decision is recorded against the school's configured class progression."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadLookups()}
              isLoading={loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            <Button variant="primary" size="sm" onClick={() => router.push('/dashboard/results')}>
              Back to results
            </Button>
          </>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Promotion scope</CardTitle>
          <CardDescription>
            Candidates come from active enrollments in the source year and class. Destination class is optional -
            when left blank the configured class progression is followed automatically.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <FilterBar
            activeCount={[fromClassId, toClassId, toSectionId, search.trim()].filter(Boolean).length}
            onReset={() => {
              setFromClassId('');
              setToClassId('');
              setToSectionId('');
              setSearch('');
              setBulkResult(null);
            }}
          >
            <div className="w-full sm:w-48">
              <Select
                label="From academic year"
                value={fromYearId}
                onChange={(event) => setFromYearId(event.target.value)}
                options={years.map((year) => ({ value: year.id, label: year.name }))}
                placeholder="Select a year"
              />
            </div>
            <div className="w-full sm:w-48">
              <Select
                label="From class"
                value={fromClassId}
                onChange={(event) => {
                  setFromClassId(event.target.value);
                  setToSectionId('');
                }}
                options={classes
                  .filter((item) => item.isActive !== false)
                  .map((item) => ({ value: item.id, label: item.name }))}
                placeholder="Select a class"
              />
            </div>
            <div className="w-full sm:w-48">
              <Select
                label="To academic year"
                value={toYearId}
                onChange={(event) => setToYearId(event.target.value)}
                options={years
                  .filter((year) => year.id !== fromYearId)
                  .map((year) => ({
                    value: year.id,
                    label: `${year.name}${
                      ['COMPLETED', 'ARCHIVED'].includes(String(year.status || '').toUpperCase())
                        ? ' (closed)'
                        : ''
                    }`,
                  }))}
                placeholder="Select a year"
              />
            </div>
            <div className="w-full sm:w-48">
              <Select
                label="To class (optional)"
                value={toClassId}
                onChange={(event) => setToClassId(event.target.value)}
                options={[
                  { value: '', label: 'Use class progression' },
                  ...classes
                    .filter((item) => item.isActive !== false)
                    .map((item) => ({ value: item.id, label: item.name })),
                ]}
              />
            </div>
            <div className="w-full sm:w-44">
              <Select
                label="To section (optional)"
                value={toSectionId}
                onChange={(event) => setToSectionId(event.target.value)}
                options={[
                  { value: '', label: 'No section' },
                  ...scopeSections.map((section) => ({ value: section.id, label: section.name })),
                ]}
                disabled={!toClassId}
              />
            </div>
            <div className="w-full sm:w-56">
              <SearchField value={search} onValueChange={setSearch} placeholder="Search candidates" />
            </div>
          </FilterBar>

          {!fromClassId ? (
            <Alert type="info" compact>
              Choose the source academic year and class to preview promotion eligibility.
            </Alert>
          ) : null}
          {toYearId && toYearId === fromYearId ? (
            <Alert type="error" compact>
              The destination academic year must be different from the source year.
            </Alert>
          ) : null}

          {activePolicy ? (
            <div className="flex flex-col gap-3 rounded-surface border border-border bg-muted/30 p-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Settings2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  <span className="text-sm font-medium text-foreground">
                    Policy: {activePolicy.name}
                  </span>
                  <span className="rounded-full border border-border bg-card px-2 py-0.5 text-xs text-muted-foreground">
                    {activePolicy.allowIncompleteRecords
                      ? 'Incomplete records allowed'
                      : 'Complete records required'}
                  </span>
                  {activePolicy.minimumAverage != null ? (
                    <span className="rounded-full border border-border bg-card px-2 py-0.5 text-xs text-muted-foreground">
                      Min average {activePolicy.minimumAverage}%
                    </span>
                  ) : null}
                  {activePolicy.requirePublishedReportCard ? (
                    <span className="rounded-full border border-border bg-card px-2 py-0.5 text-xs text-muted-foreground">
                      Published report card required
                    </span>
                  ) : null}
                </div>
                {activePolicy.description ? (
                  <p className="text-xs text-muted-foreground">{activePolicy.description}</p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Students without a complete, available academic record are blocked unless the policy explicitly
                    allows incomplete records.
                  </p>
                )}
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={openPolicyModal}
                leftIcon={<Settings2 className="h-4 w-4" />}
              >
                Edit policy
              </Button>
            </div>
          ) : null}

          {destinationReady && preview?.toYear ? (
            <Alert type={preview.toYear.status === 'COMPLETED' || preview.toYear.status === 'ARCHIVED' ? 'error' : 'info'} compact>
              Destination: {preview.toClass ? preview.toClass.name : 'auto class progression'} into{' '}
              {preview.toYear.name}.
              {preview.toYear.status === 'COMPLETED' || preview.toYear.status === 'ARCHIVED'
                ? ' This year is closed and cannot receive students.'
                : ''}
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      {bulkResult ? (
        <Alert
          type={bulkResult.excluded?.length ? 'warning' : 'success'}
          title={
            bulkResult.excluded?.length
              ? 'Bulk promotion completed with exclusions'
              : 'Bulk promotion completed'
          }
        >
          <div className="space-y-2">
            <p>
              Processed {totalForOutcome(bulkResult)} of {bulkResult.total} student
              {bulkResult.total === 1 ? '' : 's'}: {bulkResult.promoted} promoted, {bulkResult.repeated} repeated,{' '}
              {bulkResult.graduated} graduated, {bulkResult.withdrawn} withdrawn, {bulkResult.transferred} transferred,{' '}
              {bulkResult.pending} pending review.
            </p>
            {bulkResult.excluded?.length ? (
              <ul className="list-disc space-y-1 pl-5">
                {bulkResult.excluded.map((item, index) => (
                  <li key={`${item.studentId}-${index}`}>
                    <span className="font-medium">{item.studentName || item.studentId}</span>:{' '}
                    {item.reasons.join(' ')}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </Alert>
      ) : null}

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div>
            <h2 className="text-base font-semibold text-foreground">Promotion candidates</h2>
            <p className="text-xs text-muted-foreground">
              {preview
                ? `${preview.summary.total} candidate${preview.summary.total === 1 ? '' : 's'} · ${preview.summary.eligible} eligible · ${preview.summary.blocked} blocked · ${preview.summary.pending} pending · ${preview.summary.alreadyProcessed} already processed`
                : 'Select a source year and class to preview candidates.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={!destinationReady || eligibleCandidates.length === 0}
              isLoading={bulkRunning}
              leftIcon={<ArrowRight className="h-4 w-4" />}
              onClick={() => setBulkOpen(true)}
            >
              Promote eligible ({eligibleCandidates.length})
            </Button>
          </div>
        </div>

        {!fromYearId || !fromClassId || !toYearId || fromYearId === toYearId ? (
          <div className="p-4 sm:p-6">
            <EmptyState
              icon={<GraduationCap className="h-6 w-6" />}
              title="Choose a promotion scope"
              description="Select the source academic year, source class and a different destination academic year to review eligibility."
            />
          </div>
        ) : loading || previewLoading ? (
          <div className="p-4 sm:p-6">
            <SkeletonTable rows={6} />
          </div>
        ) : previewError ? (
          <div className="p-4 sm:p-6">
            <ErrorState
              title="Promotion preview could not be loaded"
              description={previewError}
              action={
                <Button variant="outline" size="sm" onClick={refreshAll}>
                  Try again
                </Button>
              }
            />
          </div>
        ) : (
          <>
            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    <TableHead>Current class</TableHead>
                    <TableHead>Academic record</TableHead>
                    <TableHead>Eligibility</TableHead>
                    <TableHead>Recorded decision</TableHead>
                    <TableHead align="right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.length === 0 ? (
                    <TableEmptyRow colSpan={6}>
                      <EmptyState
                        icon={<GraduationCap className="h-6 w-6" />}
                        title="No promotion candidates"
                        description={
                          search.trim()
                            ? 'No candidates match your search for this scope.'
                            : 'This source class has no active enrollments in the selected year.'
                        }
                      />
                    </TableEmptyRow>
                  ) : (
                    paged.map((candidate) => (
                      <TableRow key={candidate.enrollmentId}>
                        <TableCell className="font-medium text-foreground">
                          {candidate.studentName}
                          {candidate.studentNumber ? (
                            <span className="block text-xs text-muted-foreground">
                              {candidate.studentNumber}
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          {candidate.className}
                          {candidate.sectionName ? ` · ${candidate.sectionName}` : ''}
                          {candidate.isFinalClass ? (
                            <span className="block text-xs text-muted-foreground">Final class</span>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          {candidate.reportCard ? (
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <StatusBadge status={candidate.reportCard.status} />
                                {candidate.reportCard.promotionStatus ? (
                                  <StatusBadge status={candidate.reportCard.promotionStatus} />
                                ) : null}
                              </div>
                              <span className="block text-xs text-muted-foreground">
                                {candidate.reportCard.averagePercentage != null
                                  ? `${Number(candidate.reportCard.averagePercentage).toFixed(1)}%`
                                  : 'No average'}
                                {candidate.reportCard.isIncomplete ? ' · Incomplete' : ''}
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">No report card</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="max-w-xs space-y-1">
                            <span
                              className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${eligibilityTone(candidate.eligibility.status)}`}
                            >
                              {eligibilityLabel(candidate.eligibility.status)}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                              Recommended: {outcomeLabel(candidate.eligibility.recommendedOutcome)}
                              {candidate.suggestedClassName
                                ? ` → ${candidate.suggestedClassName}`
                                : ''}
                            </span>
                            {candidate.eligibility.blockers?.length ? (
                              <ul className="space-y-0.5 text-xs text-danger-700">
                                {candidate.eligibility.blockers.slice(0, 2).map((message, index) => (
                                  <li key={index} className="flex gap-1">
                                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                                    <span>{message}</span>
                                  </li>
                                ))}
                              </ul>
                            ) : null}
                            {candidate.eligibility.warnings?.length ? (
                              <ul className="space-y-0.5 text-xs text-warning-700">
                                {candidate.eligibility.warnings.slice(0, 2).map((message, index) => (
                                  <li key={index}>{message}</li>
                                ))}
                              </ul>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell>
                          {candidate.existingPromotion ? (
                            <div className="space-y-1">
                              <StatusBadge
                                status={candidate.existingPromotion.outcome}
                                label={outcomeLabel(candidate.existingPromotion.outcome)}
                              />
                              <span className="block text-xs text-muted-foreground">
                                {candidate.existingPromotion.reason || 'No reason recorded'}
                              </span>
                            </div>
                          ) : candidate.destinationEnrollment ? (
                            <span className="text-xs text-muted-foreground">
                              Already enrolled in destination year ·{' '}
                              {candidate.destinationEnrollment.className || 'class'}
                            </span>
                          ) : (
                            <span className="text-xs text-muted-foreground">Not processed</span>
                          )}
                        </TableCell>
                        <TableCell align="right">
                          <Button
                            size="xs"
                            variant="primary"
                            disabled={candidate.existingPromotion?.status === 'COMPLETED'}
                            onClick={() => openAction(candidate)}
                          >
                            Record outcome
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </TableContainer>
            {filteredCandidates.length > 0 ? (
              <div className="border-t border-border px-4 py-3">
                <Pagination
                  page={page}
                  pageSize={PAGE_SIZE}
                  total={filteredCandidates.length}
                  onPageChange={setPage}
                />
              </div>
            ) : null}
          </>
        )}
      </Card>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-5">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
              <History className="h-4 w-4" aria-hidden="true" />
              Promotion decisions
            </h2>
            <p className="text-xs text-muted-foreground">
              Audit trail of individual and bulk outcomes for this academic transition.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setRecordsVersion((value) => value + 1)}
            isLoading={recordsLoading}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          >
            Refresh history
          </Button>
        </div>
        <div className="grid gap-3 border-b border-border px-4 py-3 sm:grid-cols-3 sm:px-5">
          <Select
            label="Outcome filter"
            value={historyOutcome}
            onChange={(event) => setHistoryOutcome(event.target.value)}
            options={[
              { value: '', label: 'All outcomes' },
              ...OUTCOMES.map((item) => ({ value: item.value, label: item.label })),
            ]}
          />
          <Select
            label="Status filter"
            value={historyStatus}
            onChange={(event) => setHistoryStatus(event.target.value)}
            options={[
              { value: '', label: 'All statuses' },
              { value: 'COMPLETED', label: 'Completed' },
              { value: 'PENDING', label: 'Pending' },
              { value: 'EXCLUDED', label: 'Excluded' },
              { value: 'FAILED', label: 'Failed' },
            ]}
          />
          <div className="flex items-end">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setHistoryOutcome('');
                setHistoryStatus('');
              }}
              disabled={!historyOutcome && !historyStatus}
            >
              Clear history filters
            </Button>
          </div>
        </div>
        {recordsError ? (
          <div className="p-4 sm:p-6">
            <ErrorState title="Promotion history could not be loaded" description={recordsError} />
          </div>
        ) : recordsLoading ? (
          <div className="p-4 sm:p-6">
            <SkeletonTable rows={4} />
          </div>
        ) : (
          <TableContainer>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Student</TableHead>
                  <TableHead>Transition</TableHead>
                  <TableHead>Outcome</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Reason / average</TableHead>
                  <TableHead>Processed</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {records.length === 0 ? (
                  <TableEmptyRow colSpan={6}>
                    <EmptyState
                      icon={<History className="h-6 w-6" />}
                      title="No promotion decisions recorded"
                      description="Decisions for the selected academic years will appear here."
                    />
                  </TableEmptyRow>
                ) : (
                  records.slice(0, 100).map((record) => (
                    <TableRow key={record.id}>
                      <TableCell className="font-medium text-foreground">
                        {record.studentName}
                        {record.studentNumber ? (
                          <span className="block text-xs text-muted-foreground">
                            {record.studentNumber}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <span className="block text-sm">
                          {record.fromClassName || '-'}
                          {record.fromSectionName ? ` · ${record.fromSectionName}` : ''}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {record.fromAcademicYearName || '-'} → {record.toAcademicYearName || '-'}
                          {record.toClassName
                            ? ` · ${record.toClassName}${record.toSectionName ? ` · ${record.toSectionName}` : ''}`
                            : ''}
                        </span>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={record.outcome} label={outcomeLabel(record.outcome)} />
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={record.status} />
                      </TableCell>
                      <TableCell>
                        <span className="block text-sm">
                          {record.reason || <span className="text-muted-foreground">No reason</span>}
                        </span>
                        {record.averagePercentage != null ? (
                          <span className="block text-xs text-muted-foreground">
                            Average {Number(record.averagePercentage).toFixed(1)}%
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <span className="text-xs text-muted-foreground">
                          {record.processedAt
                            ? new Date(record.processedAt).toLocaleString()
                            : new Date(record.createdAt).toLocaleString()}
                        </span>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Card>

      <Modal
        isOpen={Boolean(actionCandidate)}
        onClose={closeAction}
        title="Record promotion outcome"
        description={
          actionCandidate
            ? `${actionCandidate.studentName} · ${actionCandidate.className}${
                actionCandidate.sectionName ? ` · ${actionCandidate.sectionName}` : ''
              } → ${years.find((year) => year.id === toYearId)?.name || 'destination year'}`
            : undefined
        }
        size="lg"
        hideCloseButton={actionSaving}
        footerActions={
          <>
            <Button variant="outline" onClick={closeAction} disabled={actionSaving}>
              Cancel
            </Button>
            <Button
              variant="primary"
              isLoading={actionSaving}
              disabled={actionAlreadyComplete || actionBlockedByPreview}
              onClick={() => void submitAction()}
            >
              Confirm outcome
            </Button>
          </>
        }
      >
        {actionCandidate ? (
          <div className="space-y-4">
            {actionError ? (
              <Alert type="error" compact>
                {actionError}
              </Alert>
            ) : null}
            {actionAlreadyComplete ? (
              <Alert type="info" compact>
                This student already has a completed promotion decision for this academic transition.
              </Alert>
            ) : actionCandidate.existingPromotion?.status === 'PENDING' ? (
              <Alert type="warning" compact>
                A pending review decision exists. Choosing a final outcome will update that pending record.
              </Alert>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                label="Outcome"
                value={outcome}
                onChange={(event) => handleOutcomeChange(event.target.value as PromotionOutcome)}
                options={OUTCOMES.map((item) => ({ value: item.value, label: item.label }))}
                disabled={actionAlreadyComplete}
              />
              <div className="rounded-surface border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
                {selectedOutcomeMeta.description}
              </div>
            </div>

            {selectedOutcomeMeta.requiresClass ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Select
                  label="Destination class *"
                  value={destClassId}
                  onChange={(event) => {
                    setDestClassId(event.target.value);
                    setDestSectionId('');
                    setActionError('');
                  }}
                  options={(preview?.classes || [])
                    .filter((item) => item.isActive)
                    .map((item) => ({ value: item.id, label: item.name }))}
                  placeholder="Select a class"
                  helperText={
                    outcome === 'REPEATED'
                      ? 'Repetition stays in the current class.'
                      : actionCandidate.suggestedClassName
                        ? `Suggested next class: ${actionCandidate.suggestedClassName}`
                        : 'No next class is configured; choose a later class or graduate instead.'
                  }
                />
                <Select
                  label="Destination section"
                  value={destSectionId}
                  onChange={(event) => setDestSectionId(event.target.value)}
                  options={[
                    { value: '', label: 'No section' },
                    ...modalSections.map((section) => ({ value: section.id, label: section.name })),
                  ]}
                  disabled={!destClassId}
                  placeholder="Select a section"
                />
              </div>
            ) : null}

            <Textarea
              label={`Reason${selectedOutcomeMeta.requiresReason ? ' *' : ' (optional)'}`}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setActionError('');
              }}
              rows={3}
              maxLength={500}
              placeholder={
                selectedOutcomeMeta.requiresReason
                  ? 'Explain why this outcome is being recorded.'
                  : 'Optional note for the audit trail.'
              }
              disabled={actionAlreadyComplete}
            />

            {actionCandidate.eligibility.blockers?.length ? (
              <Alert type="error" title="Eligibility blockers">
                <ul className="list-disc space-y-1 pl-5">
                  {actionCandidate.eligibility.blockers.map((message, index) => (
                    <li key={index}>{message}</li>
                  ))}
                </ul>
              </Alert>
            ) : null}
            {selectedCandidateOutcome?.errors?.length ? (
              <Alert type="warning" title={`${selectedOutcomeMeta.label} notes`}>
                <ul className="list-disc space-y-1 pl-5">
                  {selectedCandidateOutcome.errors.map((message, index) => (
                    <li key={index}>{message}</li>
                  ))}
                </ul>
              </Alert>
            ) : null}
            {selectedCandidateOutcome?.warnings?.length ? (
              <Alert type="info">
                <ul className="list-disc space-y-1 pl-5">
                  {selectedCandidateOutcome.warnings.map((message, index) => (
                    <li key={index}>{message}</li>
                  ))}
                </ul>
              </Alert>
            ) : null}

            {actionCandidate.reportCard ? (
              <div className="flex flex-wrap items-center gap-2 rounded-surface border border-border px-3 py-2 text-xs text-muted-foreground">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Report card: {actionCandidate.reportCard.status}
                {actionCandidate.reportCard.averagePercentage != null
                  ? ` · ${Number(actionCandidate.reportCard.averagePercentage).toFixed(1)}%`
                  : ''}
                {actionCandidate.reportCard.isIncomplete ? ' · Incomplete' : ''}
                {actionCandidate.reportCard.promotionStatus
                  ? ` · ${actionCandidate.reportCard.promotionStatus}`
                  : ''}
              </div>
            ) : (
              <Alert type="warning" compact>
                No report card is on file for the source year. Promotion or graduation will be blocked unless the
                promotion policy allows incomplete records.
              </Alert>
            )}
          </div>
        ) : null}
      </Modal>

      <Modal
        isOpen={bulkOpen}
        onClose={() => (bulkRunning ? undefined : setBulkOpen(false))}
        title={`Review bulk promotion (${eligibleCandidates.length} eligible)`}
        description={`Promote or graduate eligible students into ${destinationLabel}. Blocked, pending-review and already-processed students are excluded and recorded with their reasons.`}
        size="xl"
        hideCloseButton={bulkRunning}
        footerActions={
          <>
            <Button
              variant="outline"
              onClick={() => setBulkOpen(false)}
              disabled={bulkRunning}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              isLoading={bulkRunning}
              disabled={eligibleCandidates.length === 0}
              onClick={() => void promoteEligible()}
            >
              Process {eligibleCandidates.length} eligible student
              {eligibleCandidates.length === 1 ? '' : 's'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {OUTCOMES.filter((item) => item.value === 'PROMOTED' || item.value === 'REPEATED' || item.value === 'GRADUATED').map(
              (item) => (
                <span
                  key={item.value}
                  className="rounded-full border border-border bg-muted/40 px-3 py-1 text-xs font-medium text-foreground"
                >
                  {item.label}: {bulkOutcomeCounts[item.value] || 0}
                </span>
              ),
            )}
            <span className="rounded-full border border-warning-200 bg-warning-50 px-3 py-1 text-xs font-medium text-warning-800">
              Excluded: {skippedCandidates.length}
            </span>
          </div>

          <div>
            <h3 className="mb-2 text-sm font-semibold text-foreground">
              Students to be processed
            </h3>
            {eligibleCandidates.length === 0 ? (
              <p className="rounded-surface border border-border bg-muted/30 p-3 text-sm text-muted-foreground">
                No eligible students are available in this scope.
              </p>
            ) : (
              <div className="max-h-64 overflow-y-auto rounded-surface border border-border">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-muted/80 text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Student</th>
                      <th className="px-3 py-2 font-medium">Current class</th>
                      <th className="px-3 py-2 font-medium">Outcome</th>
                      <th className="px-3 py-2 font-medium">Destination</th>
                    </tr>
                  </thead>
                  <tbody>
                    {eligibleCandidates.map((candidate) => {
                      const recommended = candidate.eligibility.recommendedOutcome;
                      const evaluation = candidate.eligibility.byOutcome?.[recommended];
                      const destinationClass =
                        evaluation?.toClassId ||
                        (recommended === 'REPEATED' ? candidate.classId : candidate.suggestedClassId);
                      const targetClass = classes.find((item) => item.id === destinationClass);
                      return (
                        <tr key={candidate.enrollmentId} className="border-t border-border">
                          <td className="px-3 py-2 font-medium text-foreground">
                            {candidate.studentName}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground">
                            {candidate.className}
                            {candidate.sectionName ? ` · ${candidate.sectionName}` : ''}
                          </td>
                          <td className="px-3 py-2">{outcomeLabel(recommended)}</td>
                          <td className="px-3 py-2 text-muted-foreground">
                            {targetClass?.name || (recommended === 'GRADUATED' ? 'Graduated' : '-')}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {skippedCandidates.length > 0 ? (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-foreground">
                Students excluded from this bulk run
              </h3>
              <div className="max-h-56 overflow-y-auto rounded-surface border border-warning-200 bg-warning-50/40">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-warning-50 text-xs uppercase text-warning-800">
                    <tr>
                      <th className="px-3 py-2 font-medium">Student</th>
                      <th className="px-3 py-2 font-medium">Eligibility</th>
                      <th className="px-3 py-2 font-medium">Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {skippedCandidates.map((candidate) => (
                      <tr key={candidate.enrollmentId} className="border-t border-warning-200">
                        <td className="px-3 py-2 font-medium text-foreground">
                          {candidate.studentName}
                        </td>
                        <td className="px-3 py-2 text-warning-800">
                          {eligibilityLabel(candidate.eligibility.status)}
                        </td>
                        <td className="px-3 py-2 text-xs text-muted-foreground">
                          {candidate.eligibility.blockers?.[0] ||
                            candidate.eligibility.warnings?.[0] ||
                            (candidate.existingPromotion
                              ? `Recorded as ${outcomeLabel(candidate.existingPromotion.outcome)}`
                              : 'Not eligible')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </div>
      </Modal>

      <Modal
        isOpen={policyModalOpen}
        onClose={() => (policySaving ? undefined : setPolicyModalOpen(false))}
        title="Promotion policy"
        description="Controls how academic readiness is enforced before a student can be promoted or graduated."
        size="lg"
        hideCloseButton={policySaving}
        footerActions={
          <>
            <Button
              variant="outline"
              onClick={() => setPolicyModalOpen(false)}
              disabled={policySaving}
            >
              Cancel
            </Button>
            <Button variant="primary" isLoading={policySaving} onClick={() => void savePolicy()}>
              Save policy
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {policyError ? (
            <Alert type="error" compact>
              {policyError}
            </Alert>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Policy name"
              value={policyDraft.name}
              onChange={(event) =>
                setPolicyDraft((draft) => ({ ...draft, name: event.target.value }))
              }
              maxLength={120}
            />
            <Input
              label="Minimum average (%)"
              type="number"
              min={0}
              max={100}
              step="0.1"
              value={policyDraft.minimumAverage}
              onChange={(event) =>
                setPolicyDraft((draft) => ({ ...draft, minimumAverage: event.target.value }))
              }
              placeholder="No minimum"
              helperText="Leave blank for no minimum average requirement."
            />
          </div>
          <Textarea
            label="Description"
            value={policyDraft.description}
            onChange={(event) =>
              setPolicyDraft((draft) => ({ ...draft, description: event.target.value }))
            }
            rows={2}
            maxLength={500}
          />
          <div className="space-y-3 rounded-surface border border-border p-3">
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-input"
                checked={policyDraft.requirePublishedReportCard}
                onChange={(event) =>
                  setPolicyDraft((draft) => ({
                    ...draft,
                    requirePublishedReportCard: event.target.checked,
                  }))
                }
              />
              <span>
                <span className="block font-medium text-foreground">Require a published report card</span>
                <span className="block text-xs text-muted-foreground">
                  Report cards must be published or locked before promotion or graduation.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-input"
                checked={policyDraft.allowIncompleteRecords}
                onChange={(event) =>
                  setPolicyDraft((draft) => ({
                    ...draft,
                    allowIncompleteRecords: event.target.checked,
                  }))
                }
              />
              <span>
                <span className="block font-medium text-foreground">
                  Allow incomplete or unavailable academic records
                </span>
                <span className="block text-xs text-muted-foreground">
                  Explicitly permits promotion when a complete report card is missing. Leave off to block those
                  students.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-input"
                checked={policyDraft.allowNotPromotedOverride}
                onChange={(event) =>
                  setPolicyDraft((draft) => ({
                    ...draft,
                    allowNotPromotedOverride: event.target.checked,
                  }))
                }
              />
              <span>
                <span className="block font-medium text-foreground">
                  Allow override of NOT PROMOTED report card outcomes
                </span>
                <span className="block text-xs text-muted-foreground">
                  Lets an administrator promote a student whose report card says NOT PROMOTED.
                </span>
              </span>
            </label>
          </div>
        </div>
      </Modal>
    </div>
  );
}
