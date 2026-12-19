import {
  BadRequestException,
  GoneException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateReportDefinitionDto,
  ExecuteReportDto,
  CreateReportScheduleDto,
  UpdateReportDefinitionDto,
  CreateReportDatasetDto,
  CreateReportFieldDto,
} from './dto/report.dto';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { isRedisUnavailableError } from '../redis/redis-connection';
import { PdfService } from '../common/pdf/pdf.service';
import { isValidTimezone } from '../common/utils/localization';
import { validateReportParameters } from './report-utils';
import {
  fetchReportData,
  isDatasetFieldValidForModel,
  isAllowedDatasetModel,
  projectReportData,
} from './report-data';
import { renderReportExport } from './report-file';

@Injectable()
export class ReportsService {
  constructor(
    private prisma: PrismaService,
    @InjectQueue('reports') private reportQueue: Queue,
    @Optional() private pdf?: PdfService,
  ) {}

  async createDefinition(schoolId: string | null, dto: CreateReportDefinitionDto, actorId: string) {
    const { config, ...data } = dto;

    if (data.datasetId) {
      const dataset = await this.prisma.reportDataset.findUnique({ where: { id: data.datasetId } });
      if (!dataset) throw new BadRequestException('Report dataset not found.');
    }

    return this.prisma.$transaction(async (tx) => {
      const definition = await tx.reportDefinition.create({
        data: {
          ...data,
          schoolId,
          currentVersion: 1,
        },
      });

      await tx.reportVersion.create({
        data: {
          reportDefinitionId: definition.id,
          version: 1,
          config: (config || {}) as any,
          createdById: actorId,
          changeDescription: 'Initial version',
        },
      });

      return definition;
    });
  }

  async updateDefinition(schoolId: string, id: string, dto: UpdateReportDefinitionDto, actorId: string) {
    const definition = await this.findOneDefinition(schoolId, id);
    if (definition.schoolId !== schoolId) {
      throw new BadRequestException('Platform-default report definitions cannot be modified by a school.');
    }
    const definitionMeta = {
      ...(dto.name !== undefined ? { name: dto.name } : {}),
      ...(dto.description !== undefined ? { description: dto.description } : {}),
      ...(dto.status !== undefined ? { status: dto.status } : {}),
    };

    if (dto.config === undefined) {
      if (!Object.keys(definitionMeta).length) {
        throw new BadRequestException('No report definition changes were supplied.');
      }
      return this.prisma.reportDefinition.update({
        where: { id: definition.id },
        data: definitionMeta,
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const newVersionNumber = definition.currentVersion + 1;

      const version = await tx.reportVersion.create({
        data: {
          reportDefinitionId: id,
          version: newVersionNumber,
          config: (dto.config || {}) as any,
          changeDescription: dto.changeDescription,
          createdById: actorId,
        },
      });

      await tx.reportDefinition.update({
        where: { id },
        data: { ...definitionMeta, currentVersion: newVersionNumber },
      });

      return version;
    });
  }

  async findAllDefinitions(schoolId: string) {
    return this.prisma.reportDefinition.findMany({
      where: {
        OR: [{ schoolId }, { schoolId: null }],
        status: 'ACTIVE',
      },
      include: {
        dataset: { include: { fields: true } },
      },
      orderBy: { category: 'asc' },
    });
  }

  async findOneDefinition(schoolId: string, id: string) {
    const definition = await this.prisma.reportDefinition.findFirst({
      where: { id, OR: [{ schoolId }, { schoolId: null }] },
      include: {
        dataset: { include: { fields: true } },
        versions: { orderBy: { version: 'desc' }, take: 1 },
      },
    });
    if (!definition) throw new NotFoundException('Report definition not found');
    return definition;
  }

  async executeReport(schoolId: string, id: string, dto: ExecuteReportDto, actorId: string) {
    const definition = await this.findOneDefinition(schoolId, id);
    if (definition.status !== 'ACTIVE') {
      throw new BadRequestException('Report definition is not active.');
    }
    const latestVersion = definition.versions[0];
    if (!latestVersion) {
      throw new BadRequestException('Report definition has no version to execute.');
    }

    const parameters = validateReportParameters(dto.parameters, {
      category: definition.category,
      dataset: definition.dataset,
    });

    const execution = await this.prisma.reportExecution.create({
      data: {
        schoolId,
        reportDefinitionId: id,
        reportVersionId: latestVersion.id,
        executedById: actorId,
        parameters: parameters as any,
        format: dto.format || 'PDF',
        status: 'PENDING',
      },
    });

    // Add to BullMQ for background processing
    try {
      await this.reportQueue.add('process-report', { executionId: execution.id });
    } catch (error) {
      await this.prisma.reportExecution.update({
        where: { id: execution.id },
        data: {
          status: 'FAILED',
          error: 'Background report queue unavailable; execution was not queued.',
        },
      });
      if (isRedisUnavailableError(error)) {
        throw new ServiceUnavailableException(
          'Report generation is temporarily unavailable because the background queue is offline. The report was not queued.',
        );
      }
      throw error;
    }

    return execution;
  }

  // Dataset Management
  async createDataset(dto: CreateReportDatasetDto) {
    if (!isAllowedDatasetModel(dto.baseModel)) {
      throw new BadRequestException('This dataset base model is not available for reporting.');
    }
    return this.prisma.reportDataset.create({
      data: dto,
    });
  }

  async addFieldToDataset(datasetId: string, dto: CreateReportFieldDto) {
    const dataset = await this.prisma.reportDataset.findUnique({ where: { id: datasetId } });
    if (!dataset) throw new NotFoundException('Report dataset not found.');
    if (!isDatasetFieldValidForModel(dataset.baseModel, dto.code)) {
      throw new BadRequestException(
        'This field is not a reportable scalar column on the dataset model, or it is sensitive.',
      );
    }
    const existing = await this.prisma.reportField.findFirst({
      where: { datasetId, code: dto.code.trim() },
    });
    if (existing) {
      throw new BadRequestException('This field already exists on the dataset.');
    }
    return this.prisma.reportField.create({
      data: {
        ...dto,
        code: dto.code.trim(),
        datasetId,
      },
    });
  }

  async findAllDatasets() {
    return this.prisma.reportDataset.findMany({
      include: { fields: true },
      orderBy: { name: 'asc' },
    });
  }

  async getExecutions(schoolId: string, definitionId?: string) {
    return this.prisma.reportExecution.findMany({
      where: { schoolId, ...(definitionId ? { reportDefinitionId: definitionId } : {}) },
      include: {
        reportDefinition: true,
        reportVersion: true,
        executedBy: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async downloadExecution(schoolId: string, id: string) {
    const execution = await this.prisma.reportExecution.findFirst({
      where: { id, schoolId },
      include: {
        reportDefinition: {
          include: { dataset: { include: { fields: true } } },
        },
        reportVersion: true,
        school: { select: { name: true, timezone: true } },
      },
    });
    if (!execution) throw new NotFoundException('Report execution not found.');

    const definition = execution.reportDefinition;
    if (
      !definition ||
      (definition.schoolId && definition.schoolId !== schoolId)
    ) {
      throw new NotFoundException('Report execution not found.');
    }

    if (execution.status === 'EXPIRED') {
      throw new GoneException('This report export has expired. Run the report again.');
    }
    if (execution.expiresAt && new Date(execution.expiresAt).getTime() < Date.now()) {
      await this.prisma.reportExecution.update({
        where: { id: execution.id },
        data: { status: 'EXPIRED' },
      });
      throw new GoneException('This report export has expired. Run the report again.');
    }
    if (execution.status !== 'COMPLETED') {
      throw new BadRequestException('This report is not ready for download.');
    }

    const parameters = validateReportParameters(execution.parameters, {
      category: definition.category,
      dataset: definition.dataset,
    });
    const rows = await fetchReportData(this.prisma, {
      ...execution,
      parameters,
    });
    const projected = projectReportData(rows, execution.reportVersion?.config, {
      datasetFields: definition.dataset?.fields,
    });
    const rendered = await renderReportExport(
      {
        title: definition.name || 'Report',
        schoolName: execution.school?.name,
        format: execution.format,
        data: projected,
        parameters,
        generatedAt: new Date(),
      },
      this.pdf,
    );

    return rendered;
  }

  async createSchedule(schoolId: string, dto: CreateReportScheduleDto, actorId: string) {
    if (dto.timezone && !isValidTimezone(dto.timezone)) {
      throw new BadRequestException('Invalid schedule timezone.');
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(dto.time || ''))) {
      throw new BadRequestException('Schedule time must use 24-hour HH:mm format.');
    }
    if (dto.frequency === 'WEEKLY' && dto.dayOfWeek === undefined) {
      throw new BadRequestException('dayOfWeek is required for weekly schedules.');
    }
    if (dto.frequency === 'MONTHLY' && dto.dayOfMonth === undefined) {
      throw new BadRequestException('dayOfMonth is required for monthly schedules.');
    }
    const definition = await this.prisma.reportDefinition.findFirst({
      where: {
        id: dto.reportDefinitionId,
        OR: [{ schoolId }, { schoolId: null }],
        status: 'ACTIVE',
      },
      include: { dataset: { include: { fields: true } } },
    });
    if (!definition) {
      throw new NotFoundException('Report definition not found for this school.');
    }

    const parameters = validateReportParameters(dto.parameters, {
      category: definition.category,
      dataset: definition.dataset,
    });
    const { recipients, ...data } = dto;

    return this.prisma.reportSchedule.create({
      data: {
        ...data,
        parameters: parameters as any,
        schoolId,
        createdById: actorId,
        recipients: {
          create: recipients || [],
        },
      },
      include: { recipients: true },
    });
  }

  async getSchedules(schoolId: string) {
    return this.prisma.reportSchedule.findMany({
      where: { schoolId },
      include: { reportDefinition: true, recipients: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async deleteDefinition(schoolId: string, id: string) {
    const definition = await this.findOneDefinition(schoolId, id);
    if (definition.schoolId === null) {
      throw new BadRequestException('Cannot delete platform-default report definitions');
    }

    return this.prisma.reportDefinition.update({
      where: { id },
      data: { status: 'ARCHIVED' },
    });
  }

  async deleteSchedule(schoolId: string, id: string) {
    const schedule = await this.prisma.reportSchedule.findFirst({
      where: { id, schoolId },
    });
    if (!schedule) throw new NotFoundException('Schedule not found');

    return this.prisma.reportSchedule.delete({
      where: { id },
    });
  }
}
