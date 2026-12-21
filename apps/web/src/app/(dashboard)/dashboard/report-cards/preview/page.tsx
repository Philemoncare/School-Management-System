'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { apiFetch, apiFetchBlob } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { showFeedback } from '@/components/layout/global-feedback';
import { ArrowLeft, Download, Loader2, Printer, AlertCircle } from 'lucide-react';
import { ReportCardPreview } from '@/components/report-cards/ReportCardPreview';

export default function ReportCardPreviewPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const autoPrinted = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams(window.location.search);
      const studentId = params.get('studentId');
      const academicYearId = params.get('academicYearId');
      const termId = params.get('termId');
      if (!studentId || !academicYearId) {
        throw new Error('Student and academic year are required to preview a report card.');
      }
      const query = new URLSearchParams({ studentId, academicYearId });
      if (termId) query.set('termId', termId);
      const result = await apiFetch(`/results/report-cards/preview?${query.toString()}`);
      setData(result);
      if (params.get('print') === '1' && !autoPrinted.current) {
        autoPrinted.current = true;
        setTimeout(() => window.print(), 500);
      }
    } catch (err: any) {
      setError(err?.message || 'Could not load the report card preview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function downloadPdf() {
    if (!data?.id) return;
    setDownloading(true);
    try {
      const { blob, filename } = await apiFetchBlob(`/results/report-cards/${data.id}/pdf`);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename || 'report-card.pdf';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      showFeedback('SUCCESS', 'Report card PDF downloaded.');
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not download the PDF.');
    } finally {
      setDownloading(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-3 p-20 text-sm font-medium text-warm-500">
        <Loader2 className="h-5 w-5 animate-spin text-forest-700" /> Preparing report card preview…
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-2xl p-8">
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-warning-200 bg-warning-50 p-8 text-center">
          <AlertCircle className="h-8 w-8 text-warning-700" />
          <p className="text-sm font-semibold text-warning-900">{error || 'Preview unavailable'}</p>
          <p className="text-xs text-warning-800">
            Report card previews are built from published results. Publish the class results first, then try again.
          </p>
          <Link href="/dashboard/report-cards">
            <Button variant="outline" leftIcon={<ArrowLeft size={15} />}>Back to report cards</Button>
          </Link>
        </div>
      </div>
    );
  }

  const school = data.school || {};
  const template = data.template || {};
  const student = data.student || {};
  const fullName = [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' ');

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6 lg:p-8">
      <style>{`
        @page { size: A4; margin: 0; }
        @media print {
          html, body { margin: 0 !important; padding: 0 !important; background: #ffffff !important; }
          body * { visibility: hidden !important; }
          .report-print-wrap, .report-print-wrap * { visibility: visible !important; }
          .report-print-wrap {
            position: fixed !important;
            left: 0 !important;
            top: 0 !important;
            width: 210mm !important;
            margin: 0 !important;
            padding: 0 !important;
            border: 0 !important;
            box-shadow: none !important;
            background: #ffffff !important;
          }
          .report-print-root {
            width: 210mm !important;
            min-height: 297mm !important;
            margin: 0 !important;
            box-shadow: none !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .report-print-root thead { display: table-header-group; }
          .report-print-root tr, .report-print-root img { break-inside: avoid; page-break-inside: avoid; }
        }
      `}</style>
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3">
          <Link
            href={data.id ? '/dashboard/report-cards' : '/dashboard/report-cards/generate'}
            className="rounded-xl border border-warm-200 bg-card p-2 text-warm-500 hover:text-forest-700"
            aria-label="Back"
          >
            <ArrowLeft size={18} />
          </Link>
          <div>
            <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">Report card preview</h1>
            <p className="text-[11px] font-bold uppercase tracking-wide text-warm-500">
              {fullName} · {data.academicYear?.name} · {data.term?.name || 'Term'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => window.print()} leftIcon={<Printer size={15} />}>
            Print / Save as PDF
          </Button>
          {data.id ? (
            <Button onClick={downloadPdf} isLoading={downloading} leftIcon={<Download size={15} />}>
              Download PDF
            </Button>
          ) : (
            <Link href="/dashboard/report-cards/generate">
              <Button leftIcon={<Download size={15} />}>Generate to download PDF</Button>
            </Link>
          )}
        </div>
      </div>

      <div className="report-print-wrap overflow-x-auto rounded-2xl border border-warm-200 bg-ivory-100/70 p-4 shadow-xs sm:p-8">
        <div className="mx-auto w-fit shadow-xl">
          <ReportCardPreview data={data} className="report-print-root" />
        </div>
      </div>

      {!data.id && (
        <p className="rounded-xl border border-sage-200 bg-sage-50 p-3 text-xs font-semibold text-forest-800 print:hidden">
          This is a live preview from published results and has not been saved yet. Use “Generate report cards” to
          create the official records, then approve and download them as PDFs.
        </p>
      )}
      <p className="text-center text-[11px] text-warm-500 print:hidden">
        A4 portrait · The downloaded PDF uses the same {String((template.layout || 'EDITORIAL')).toLowerCase()} design, school branding and print layout.
      </p>
    </div>
  );
}
