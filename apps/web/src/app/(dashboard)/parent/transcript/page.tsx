'use client';

import React, { useState } from 'react';
import { apiFetchBlob, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { useChild } from '@/context/child-context';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Alert } from '@/components/ui/alert';
import { EmptyState } from '@/components/ui/empty-state';
import { showFeedback } from '@/components/layout/global-feedback';
import { Download, FileText, GraduationCap, RefreshCw } from 'lucide-react';

export default function ParentTranscript() {
  const { activeChild, loading: childLoading } = useChild();
  const { activeSchoolId } = useAuth();
  const [downloading, setDownloading] = useState(false);

  async function downloadTranscript() {
    if (!activeChild || !activeSchoolId) return;
    setDownloading(true);
    try {
      const { blob, filename } = await apiFetchBlob(`/parent/children/${activeChild.id}/transcript/pdf`);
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

  if (childLoading) {
    return (
      <div className="flex items-center justify-center p-20">
        <RefreshCw className="h-5 w-5 animate-spin text-forest-700" />
      </div>
    );
  }

  if (!activeChild) {
    return (
      <div className="mx-auto w-full max-w-content px-4 py-6 sm:px-6 lg:px-8">
        <EmptyState
          icon={<GraduationCap className="h-6 w-6" />}
          title="No child selected"
          description="Select a child from the Children page to view their transcript."
        />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-semibold text-foreground sm:text-2xl">
          <FileText className="h-5 w-5 text-forest-700" />
          Academic Transcript
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Download a cumulative academic record for {activeChild.firstName}.
        </p>
      </div>

      <Card>
        <CardContent className="space-y-4 p-5">
          <Alert type="info" compact>
            The transcript includes all published results across every academic year and term, with subject scores,
            grades, term averages and positions.
          </Alert>
          <Button
            variant="primary"
            onClick={() => void downloadTranscript()}
            isLoading={downloading}
            leftIcon={<Download className="h-4 w-4" />}
          >
            Download transcript PDF
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
