import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AnalyticsService } from '../analytics.service';
import { PdfService } from '../../common/pdf/pdf.service';
import { fetchReportData, projectReportData } from '../report-data';
import { renderReportExport } from '../report-file';
import { validateReportParameters } from '../report-utils';

const DAY_MS = 24 * 60 * 60 * 1000;

const SCHEDULE_DEDUPE_WINDOWS_MS: Record<string, number> = {
  DAILY: 20 * 60 * 60 * 1000,
  WEEKLY: 6 * DAY_MS,
  MONTHLY: 27 * DAY_MS,
  QUARTERLY: 85 * DAY_MS,
  TERMLY: 85 * DAY_MS,
  ANNUALLY: 350 * DAY_MS,
};

@Processor('reports')
@Injectable()
export class ReportProcessor extends WorkerHost {
  private readonly logger = new Logger(ReportProcessor.name);

  constructor(
    private prisma: PrismaService,
    private analyticsService: AnalyticsService,
    @Optional() private pdf?: PdfService,
  ) {
    super();
  }

  async process(job: Job<any, any, string>): Promise<any> {
    const data = job?.data || {};

    if (job?.name === 'periodic-snapshots') {
      return this.analyticsService.runPeriodicSnapshots();
    }

    if (data.scheduleId) {
      return this.processScheduledReport(String(data.scheduleId));
    }

    const executionId = data.executionId ? String(data.executionId) : '';
    if (!executionId) return;

    const execution = await this.prisma.reportExecution.findUnique({
      where: { id: executionId },
      include: {
        reportDefinition: {
          include: {
            dataset: { include: { fields: true } },
          },
        },
        reportVersion: true,
        school: { select: { name: true, timezone: true } },
      },
    });

    if (!execution) return;

    // Idempotency: completed/expired executions are never re-rendered, and an
    // in-flight execution is owned by whichever worker atomically claimed it.
    if (['COMPLETED', 'PROCESSING', 'EXPIRED', 'CANCELLED'].includes(String(execution.status))) {
      return;
    }

    const claim = await this.prisma.reportExecution.updateMany({
      where: { id: executionId, status: 'PENDING' },
      data: { status: 'PROCESSING', error: null },
    });
    if (Number((claim as any)?.count || 0) !== 1) {
      return;
    }

    const startTime = Date.now();
    try {
      const rows = await fetchReportData(this.prisma, execution);
      const projected = projectReportData(rows, execution.reportVersion?.config, {
        datasetFields: execution.reportDefinition?.dataset?.fields,
      });

      // Render once during processing so unsupported formats, missing PDF
      // tooling or bad column selections fail fast and are recorded.
      await renderReportExport(
        {
          title: execution.reportDefinition?.name || 'Report',
          schoolName: execution.school?.name,
          format: execution.format,
          data: projected,
          parameters: (execution.parameters || {}) as any,
          generatedAt: new Date(),
        },
        this.pdf,
      );

      // Export bytes are regenerated deterministically on download from the
      // stored definition, version and sanitized parameters. No fake external
      // storage URL is exposed.
      const fileUrl = `/reporting/executions/${execution.id}/download`;
      const endTime = Date.now();

      await this.prisma.reportExecution.update({
        where: { id: executionId },
        data: {
          status: 'COMPLETED',
          fileUrl,
          error: null,
          durationMs: Math.max(0, endTime - startTime),
          expiresAt: new Date(Date.now() + 7 * DAY_MS),
        },
      });

      return { executionId, status: 'COMPLETED', rows: projected.rows.length, fileUrl };
    } catch (error: any) {
      const message = String(error?.message || error || 'Report processing failed').slice(0, 500);
      this.logger.error(`Failed to process report ${executionId}: ${message}`);
      await this.prisma.reportExecution.updateMany({
        where: { id: executionId, status: 'PROCESSING' },
        data: { status: 'FAILED', error: message },
      });
      return { executionId, status: 'FAILED', error: message };
    }
  }

  private async processScheduledReport(scheduleId: string) {
    const schedule = await this.prisma.reportSchedule.findUnique({
      where: { id: scheduleId },
      include: {
        reportDefinition: {
          include: {
            dataset: { include: { fields: true } },
            versions: { orderBy: { version: 'desc' }, take: 1 },
          },
        },
      },
    });

    if (!schedule || !schedule.isActive) return;

    const definition = schedule.reportDefinition;
    if (!definition || definition.status !== 'ACTIVE') return;
    // Platform-default definitions (schoolId null) may be scheduled by a
    // school; school-authored definitions may only be scheduled by their owner.
    if (definition.schoolId && definition.schoolId !== schedule.schoolId) return;

    const parameters = validateReportParameters(schedule.parameters, {
      category: definition.category,
      dataset: definition.dataset,
    });

    // Deduplicate duplicate scheduler ticks/retries for the same schedule
    // window before creating another execution row.
    const windowMs =
      SCHEDULE_DEDUPE_WINDOWS_MS[String(schedule.frequency || '').toUpperCase()] ||
      SCHEDULE_DEDUPE_WINDOWS_MS.DAILY;
    const existing = await this.prisma.reportExecution.findFirst({
      where: {
        schoolId: schedule.schoolId,
        reportDefinitionId: schedule.reportDefinitionId,
        format: schedule.format,
        parameters: { equals: parameters as any },
        status: { in: ['PENDING', 'PROCESSING', 'COMPLETED'] },
        createdAt: { gte: new Date(Date.now() - windowMs) },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (existing) {
      return { executionId: existing.id, deduplicated: true };
    }

    const latestVersion = definition.versions?.[0];
    const execution = await this.prisma.reportExecution.create({
      data: {
        schoolId: schedule.schoolId,
        reportDefinitionId: schedule.reportDefinitionId,
        reportVersionId: latestVersion?.id ?? null,
        executedById: schedule.createdById,
        parameters: parameters as any,
        format: schedule.format,
        status: 'PENDING',
      },
    });

    return this.process({ data: { executionId: execution.id } } as Job);
  }
}
