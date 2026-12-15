'use client';

import React from 'react';
import PerformanceWorkspace from '@/components/performance/PerformanceWorkspace';

export default function ResultsPerformancePage() {
  return (
    <PerformanceWorkspace
      allowSharing
      title="Performance Reports"
      description="Whole-student performance across subjects, terms, assessments and attendance — share daily, weekly, monthly or term PDF reports with parents."
    />
  );
}
