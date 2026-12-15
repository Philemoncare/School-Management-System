'use client';

import React from 'react';
import PerformanceWorkspace from '@/components/performance/PerformanceWorkspace';

export default function TeacherPerformancePage() {
  return (
    <PerformanceWorkspace
      allowSharing={false}
      title="Student Performance"
      description="Whole performance for students in the classes and sections you are assigned to — results history, subject scores, assessments and attendance."
    />
  );
}
