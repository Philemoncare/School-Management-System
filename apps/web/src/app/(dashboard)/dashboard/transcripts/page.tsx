'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, apiFetchBlob, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/empty-state';
import { SkeletonTable } from '@/components/ui/loading-state';
import { Download, FileText, GraduationCap, RefreshCw } from 'lucide-react';

interface Student {
  id: string;
  firstName: string;
  lastName: string;
  studentNumber?: string | null;
}

export default function TranscriptsPage() {
  const { activeSchoolId } = useAuth();
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState('');
  const [downloading, setDownloading] = useState(false);

  const loadStudents = useCallback(async () => {
    setLoading(true);
    try {
      const all: Student[] = [];
      let page = 1;
      let hasMore = true;
      while (hasMore) {
        const data: any = await apiFetch(`/students?page=${page}&limit=100`);
        const items = Array.isArray(data?.items) ? data.items : Array.isArray(data) ? data : [];
        all.push(...items);
        hasMore = items.length === 100;
        page++;
      }
      setStudents(all);
    } catch {
      setStudents([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeSchoolId) void loadStudents();
  }, [activeSchoolId, loadStudents]);

  async function downloadTranscript() {
    if (!selectedId) {
      showFeedback('ERROR', 'Select a student to download their transcript.');
      return;
    }
    setDownloading(true);
    try {
      const { blob, filename } = await apiFetchBlob(`/results/transcripts/${selectedId}/pdf`);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename || 'transcript.pdf';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      showFeedback('SUCCESS', 'Transcript downloaded.');
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setDownloading(false);
    }
  }

  const studentOptions = [
    { value: '', label: 'Select a student' },
    ...students.map((s) => ({
      value: s.id,
      label: `${[s.firstName, s.lastName].filter(Boolean).join(' ')}${s.studentNumber ? ` (${s.studentNumber})` : ''}`,
    })),
  ];

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academic"
        title="Academic transcripts"
        description="Generate cumulative academic transcripts for students. Transcripts aggregate published results across all academic years and terms."
        actions={
          <Button variant="outline" size="sm" onClick={() => void loadStudents()} leftIcon={<RefreshCw className="h-4 w-4" />}>
            Refresh
          </Button>
        }
      />

      <Card>
        <CardContent className="space-y-4 p-5">
          <Alert type="info" compact>
            Transcripts include all published and locked results for the selected student, organised by academic year and term.
            Only students with published results will have meaningful transcripts.
          </Alert>

          {loading ? (
            <SkeletonTable rows={3} />
          ) : students.length === 0 ? (
            <EmptyState
              icon={<GraduationCap className="h-6 w-6" />}
              title="No students found"
              description="Add students to generate transcripts."
            />
          ) : (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
              <div className="w-full sm:w-80">
                <Select
                  label="Student"
                  value={selectedId}
                  onChange={(e) => setSelectedId(e.target.value)}
                  options={studentOptions}
                />
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={() => void downloadTranscript()}
                isLoading={downloading}
                disabled={!selectedId}
                leftIcon={<Download className="h-4 w-4" />}
              >
                Download transcript PDF
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <div className="border-b border-border px-4 py-3 sm:px-5">
          <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
            <FileText className="h-4 w-4 text-muted-foreground" />
            About transcripts
          </h2>
        </div>
        <CardContent className="space-y-3 p-5 text-sm text-muted-foreground">
          <p>
            A transcript is a cumulative record of a student's academic performance across all years at this school.
            It includes every published subject result, term averages, positions and year-end summaries.
          </p>
          <p>
            Transcripts are generated as PDFs with the school's branding and can be printed or shared with other
            institutions. Only results with a status of Published or Locked are included.
          </p>
          <p>
            Parents can also download their child's transcript from the parent portal.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
