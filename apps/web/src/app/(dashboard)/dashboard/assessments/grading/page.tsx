'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import PoliciesPanel from '@/components/grading/policies-panel';
import PresetsPanel from '@/components/grading/presets-panel';
import ScalesPanel from '@/components/grading/scales-panel';
import StructuresPanel from '@/components/grading/structures-panel';
import type { NamedRef } from '@/components/grading/types';
import { ArrowLeft, Layers, RefreshCw, ShieldCheck, Sparkles, Trophy } from 'lucide-react';

const TABS = [
  { id: 'policies', label: 'Policies & GPA', icon: ShieldCheck },
  { id: 'presets', label: 'Ghanaian presets', icon: Sparkles },
  { id: 'scales', label: 'Scales & bands', icon: Trophy },
  { id: 'structures', label: 'Assessment structures', icon: Layers },
] as const;

type TabId = (typeof TABS)[number]['id'];

const MANAGER_ROLES = ['SCHOOL_ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR'];

export default function GradingConfigurationPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManage = roles.some((role) => MANAGER_ROLES.includes(role));

  const [tab, setTab] = useState<TabId>('policies');
  const [nonce, setNonce] = useState(0);
  const [classes, setClasses] = useState<NamedRef[]>([]);
  const [subjects, setSubjects] = useState<NamedRef[]>([]);
  const [years, setYears] = useState<NamedRef[]>([]);
  const [refError, setRefError] = useState('');
  const [refLoading, setRefLoading] = useState(true);

  const loadReference = useCallback(async () => {
    setRefLoading(true);
    setRefError('');
    try {
      const [classData, subjectData, yearData] = await Promise.all([
        apiFetch('/classes').catch(() => []),
        apiFetch('/subjects').catch(() => []),
        apiFetch('/academic-years').catch(() => []),
      ]);
      const toRefs = (data: any): NamedRef[] =>
        (Array.isArray(data) ? data : []).map((item: any) => ({
          id: item.id,
          name: item.name,
          code: item.code,
        }));
      setClasses(toRefs(classData));
      setSubjects(toRefs(subjectData));
      setYears(toRefs(yearData));
    } catch {
      setRefError('Class, subject or academic year options could not be loaded.');
    } finally {
      setRefLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeSchoolId) return;
    void loadReference();
  }, [activeSchoolId, loadReference]);

  function refreshAll() {
    setNonce((value) => value + 1);
    void loadReference();
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <Link
        href="/dashboard/assessments"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Examination hub
      </Link>

      <PageHeader
        badge="Assessments"
        title="Grading & assessment configuration"
        description="Configure grading policies, Ghanaian presets, grade scales, grade points, GPA rules and weighted assessment structures. The backend engine is the single source of truth for every calculation."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={refreshAll}
            disabled={refLoading}
            leftIcon={<RefreshCw className={`h-4 w-4 ${refLoading ? 'animate-spin' : ''}`} />}
          >
            Refresh
          </Button>
        }
      />

      {refError && (
        <Alert type="warning" compact>
          {refError} Scoped selectors may be incomplete; server-side validation still applies.
        </Alert>
      )}

      <div
        role="tablist"
        aria-label="Grading configuration sections"
        className="flex flex-wrap gap-2 rounded-xl border border-border bg-card p-2"
      >
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40 ${
                active
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === 'policies' && (
        <PoliciesPanel
          canManage={canManage}
          classes={classes}
          subjects={subjects}
          years={years}
          nonce={nonce}
        />
      )}
      {tab === 'presets' && (
        <PresetsPanel
          canManage={canManage}
          classes={classes}
          subjects={subjects}
          years={years}
          nonce={nonce}
          onApplied={() => setNonce((value) => value + 1)}
        />
      )}
      {tab === 'scales' && <ScalesPanel canManage={canManage} nonce={nonce} />}
      {tab === 'structures' && (
        <StructuresPanel
          canManage={canManage}
          classes={classes}
          subjects={subjects}
          years={years}
          nonce={nonce}
        />
      )}
    </div>
  );
}
