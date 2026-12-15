'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';

export interface SchoolAppearance {
  id: string;
  name: string;
  logo?: string | null;
  backgroundImage?: string | null;
  backgroundPosition?: string | null;
  backgroundOverlay?: number | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
}

/**
 * Loads the active school's branding. The response is keyed to the active
 * school id and cleared on switch so one tenant's background or logo can never
 * bleed into another school's workspace.
 */
export function useSchoolAppearance() {
  const { activeSchoolId, user } = useAuth();
  const [appearance, setAppearance] = useState<SchoolAppearance | null>(null);

  const load = useCallback(async () => {
    if (!activeSchoolId) {
      setAppearance(null);
      return;
    }
    try {
      const data = await apiFetch('/school-profile/appearance');
      setAppearance(data && data.id === activeSchoolId ? data : null);
    } catch {
      setAppearance(null);
    }
  }, [activeSchoolId]);

  useEffect(() => {
    setAppearance(null);
    if (!activeSchoolId || !user) return;
    let cancelled = false;
    apiFetch('/school-profile/appearance')
      .then((data) => {
        if (!cancelled && data?.id === activeSchoolId) setAppearance(data);
      })
      .catch(() => {
        if (!cancelled) setAppearance(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSchoolId, user]);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (!activeSchoolId) return;
      if (detail?.schoolId && detail.schoolId !== activeSchoolId) return;
      void load();
    };
    window.addEventListener('schoolma:appearance-updated', handler);
    return () => window.removeEventListener('schoolma:appearance-updated', handler);
  }, [activeSchoolId, load]);

  return { appearance, reload: load };
}
