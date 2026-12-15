'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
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
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestRef.current;
    if (!activeSchoolId) {
      setAppearance(null);
      return;
    }
    try {
      const data = await apiFetch('/school-profile/appearance');
      if (requestId !== requestRef.current) return;
      setAppearance(data && data.id === activeSchoolId ? data : null);
    } catch {
      if (requestId === requestRef.current) setAppearance(null);
    }
  }, [activeSchoolId]);

  useEffect(() => {
    setAppearance(null);
    if (!activeSchoolId || !user) return;
    void load();
  }, [activeSchoolId, user, load]);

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
