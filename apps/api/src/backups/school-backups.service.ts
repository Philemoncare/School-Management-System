import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { promises as fs } from 'fs';
import { join, resolve } from 'path';
import { promisify } from 'util';
import { gzip, gunzip } from 'zlib';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { StorageService } from '../storage/storage.service';
import { decryptBuffer, encryptBuffer, isBackupEncryptionEnabled } from './backup-crypto';
import {
  GLOBAL_UPSERT_ONLY,
  coerceRow,
  dependencyOrderedModels,
  lowerFirst,
  modelHasSchoolId,
} from './backup-restore';

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

const RETENTION_DAYS = (() => {
  const raw = Number.parseInt(process.env.BACKUP_RETENTION_DAYS || '30', 10);
  return Number.isFinite(raw) && raw > 0 ? raw : 30;
})();

const DATASET_KEY_TO_MODEL: Record<string, string> = {
  studentGuardians: 'StudentGuardian',
  guardians: 'Guardian',
  roles: 'Role',
  userRoles: 'UserRole',
  userPreferences: 'UserPreference',
  schoolSettingVersions: 'SchoolSettingVersion',
  users: 'User',
  school: 'School',
};

const STAGES = [
  'QUEUED',
  'COLLECTING',
  'SERIALIZING',
  'COMPRESSING',
  'CHECKSUM',
  'STORING',
  'VERIFYING',
  'COMPLETED',
] as const;

const SENSITIVE_KEY = /(password|passcode|secret|token|api[_-]?key|apikey|hash|otp|pin|cvv|card[_-]?number|account[_-]?number|authorization|private[_-]?key|session[_-]?id)/i;

export function redactBackupValue(value: any, seen = new WeakSet<object>()): any {
  if (value === null || value === undefined) return value;
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return value.toString('base64');
  if (typeof value !== 'object') return value;
  if (typeof value?.toJSON === 'function' && value.constructor?.name === 'Decimal') {
    return value.toString();
  }
  if (seen.has(value)) return '[Circular]';
  seen.add(value);
  if (Array.isArray(value)) return value.map((item) => redactBackupValue(item, seen));
  const result: Record<string, any> = {};
  for (const [key, child] of Object.entries(value)) {
    result[key] = SENSITIVE_KEY.test(key) ? '[REDACTED]' : redactBackupValue(child, seen);
  }
  return result;
}

interface StageEntry {
  stage: string;
  status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  startedAt?: string;
  completedAt?: string;
  detail?: string;
}

@Injectable()
export class SchoolBackupsService {
  private readonly logger = new Logger(SchoolBackupsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  private backupRoot() {
    const configured = (process.env.BACKUP_DIRECTORY || '').trim();
    return configured ? resolve(configured) : resolve(join(process.cwd(), 'backups'));
  }

  private schoolDir(schoolId: string) {
    const safeId = String(schoolId).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeId) throw new BadRequestException('Invalid school for backup.');
    return join(this.backupRoot(), 'schools', safeId);
  }

  private mapBackup(backup: any) {
    if (!backup) return backup;
    return {
      ...backup,
      stageLog: Array.isArray(backup.stageLog) ? backup.stageLog : [],
      counts: backup.counts || {},
    };
  }

  async list(schoolId: string) {
    const backups = await this.prisma.schoolBackup.findMany({
      where: { schoolId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return backups.map((backup) => this.mapBackup(backup));
  }

  async get(schoolId: string, id: string) {
    const backup = await this.prisma.schoolBackup.findFirst({ where: { id, schoolId } });
    if (!backup) throw new NotFoundException('Backup not found.');
    return this.mapBackup(backup);
  }

  async start(schoolId: string, actorId?: string) {
    const running = await this.prisma.schoolBackup.findFirst({
      where: { schoolId, status: { in: ['PENDING', 'RUNNING'] } },
    });
    if (running) {
      throw new BadRequestException('A backup for this school is already in progress. Wait for it to finish before starting another.');
    }
    const school = await this.prisma.school.findUnique({ where: { id: schoolId }, select: { id: true, name: true, code: true } });
    if (!school) throw new NotFoundException('School not found.');

    const stageLog: StageEntry[] = STAGES.map((stage) => ({ stage, status: 'PENDING' }));
    const backup = await this.prisma.schoolBackup.create({
      data: {
        schoolId,
        requestedById: actorId || null,
        status: 'PENDING',
        currentStage: 'QUEUED',
        stageLog: stageLog as any,
      },
    });

    void this.execute(backup.id, schoolId, actorId).catch((error) => {
      this.logger.error(`School backup ${backup.id} crashed: ${error?.message || error}`);
    });
    return this.mapBackup(backup);
  }

  private async setStage(backupId: string, stageLog: StageEntry[], stage: string, status: 'RUNNING' | 'COMPLETED' | 'FAILED', detail?: string) {
    const nextLog = stageLog.map((entry) => ({ ...entry }));
    const entry = nextLog.find((item) => item.stage === stage);
    if (entry) {
      entry.status = status;
      if (status === 'RUNNING') entry.startedAt = new Date().toISOString();
      if (status === 'COMPLETED' || status === 'FAILED') entry.completedAt = new Date().toISOString();
      if (detail) entry.detail = detail;
    }
    await this.prisma.schoolBackup.update({
      where: { id: backupId },
      data: {
        currentStage: stage,
        stageLog: nextLog as any,
        status: status === 'FAILED' ? 'FAILED' : status === 'RUNNING' ? 'RUNNING' : undefined,
        ...(status === 'FAILED' ? { errorMessage: detail || 'Backup failed.' } : {}),
      },
    });
    return nextLog;
  }

  private async collectSchoolData(schoolId: string, onProgress?: (label: string, count: number) => void) {
    const data: Record<string, any> = {};
    const counts: Record<string, number> = {};
    const school = await this.prisma.school.findUnique({ where: { id: schoolId } });
    if (!school) throw new NotFoundException('School not found.');
    data.school = redactBackupValue(school);

    // Every tenant-owned Prisma model is discovered from the generated schema
    // so new operational tables are included automatically in future backups.
    const models: any[] = (Prisma as any)?.dmmf?.datamodel?.models || [];
    const skip = new Set(['School', 'SchoolBackup', 'ReportShare', 'User', 'PlatformBackup']);
    for (const model of models) {
      if (skip.has(model.name)) continue;
      const hasSchoolId = (model.fields || []).some(
        (field: any) => field.name === 'schoolId' && field.kind === 'scalar',
      );
      if (!hasSchoolId) continue;
      const delegate = (this.prisma as any)[lowerFirst(model.name)];
      if (!delegate?.findMany) continue;
      let rows: any[];
      try {
        rows = await delegate.findMany({ where: { schoolId } });
      } catch (error: any) {
        throw new Error(`Failed to export ${model.name}: ${error?.message || error}`);
      }
      data[lowerFirst(model.name)] = redactBackupValue(rows);
      counts[model.name] = rows.length;
      onProgress?.(model.name, counts[model.name] || 0);
    }

    // Users are exported without credentials, MFA secrets or session tokens.
    const users = await this.prisma.user.findMany({
      where: {
        OR: [
          { memberships: { some: { schoolId } } },
          { studentProfile: { schoolId } },
          { teacherProfile: { schoolId } },
          { guardianProfile: { students: { some: { student: { schoolId } } } } },
          { staffProfile: { schoolId } },
        ],
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        isActive: true,
        emailVerified: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    data.users = redactBackupValue(users);
    counts.User = users.length;

    // Join tables that do not carry schoolId directly.
    const studentIds = ((data.student || []) as any[]).map((row) => row.id);
    const userIds = users.map((user) => user.id);
    const extras: Array<[string, () => Promise<any[]>]> = [
      ['studentGuardians', () => this.prisma.studentGuardian.findMany({ where: { studentId: { in: studentIds } } })],
      ['guardians', () => this.prisma.guardian.findMany({ where: { students: { some: { student: { schoolId } } } } })],
      ['roles', () => this.prisma.role.findMany({ include: { permissions: true } })],
      ['userRoles', () => (this.prisma as any).userRole.findMany({ where: { userId: { in: userIds } } })],
      ['userPreferences', () => this.prisma.userPreference.findMany({ where: { userId: { in: userIds } } })],
      ['schoolSettingVersions', () => this.prisma.schoolSettingVersion.findMany({ where: { schoolSetting: { schoolId } } })],
    ];
    for (const [key, loader] of extras) {
      try {
        const rows = await loader();
        data[key] = redactBackupValue(rows);
        counts[key] = rows.length;
      } catch (error: any) {
        throw new Error(`Failed to export ${key}: ${error?.message || error}`);
      }
    }

    return {
      payload: {
        metadata: {
          format: 'schoolma-school-backup',
          version: 1,
          schoolId,
          schoolName: school.name,
          schoolCode: school.code,
          generatedAt: new Date().toISOString(),
          note: 'Credentials, API keys, session tokens and other secrets are redacted. All other school-scoped operational tables are included.',
        },
        counts,
        data,
      },
      counts,
    };
  }

  private async execute(backupId: string, schoolId: string, actorId?: string) {
    let stageLog: StageEntry[] = STAGES.map((stage) => ({ stage, status: 'PENDING' }));
    let currentStage = 'QUEUED';
    try {
      await this.prisma.schoolBackup.update({
        where: { id: backupId },
        data: { status: 'RUNNING', startedAt: new Date(), currentStage: 'QUEUED' },
      });
      stageLog = await this.setStage(backupId, stageLog, 'QUEUED', 'COMPLETED', 'Backup queued.');

      currentStage = 'COLLECTING';
      stageLog = await this.setStage(backupId, stageLog, 'COLLECTING', 'RUNNING');
      const { payload, counts } = await this.collectSchoolData(schoolId);
      stageLog = await this.setStage(
        backupId,
        stageLog,
        'COLLECTING',
        'COMPLETED',
        `${Object.keys(counts).length} datasets, ${Object.values(counts).reduce((sum, value) => sum + value, 0)} records.`,
      );

      currentStage = 'SERIALIZING';
      stageLog = await this.setStage(backupId, stageLog, 'SERIALIZING', 'RUNNING');
      const json = JSON.stringify(redactBackupValue(payload), (_key, value) =>
        typeof value === 'bigint' ? value.toString() : value,
      );
      stageLog = await this.setStage(backupId, stageLog, 'SERIALIZING', 'COMPLETED', `${(json.length / 1024).toFixed(1)} KB JSON.`);

      currentStage = 'COMPRESSING';
      stageLog = await this.setStage(backupId, stageLog, 'COMPRESSING', 'RUNNING');
      const compressed: any = await (gzipAsync as any)(Buffer.from(json, 'utf8'), { level: 9 });
      stageLog = await this.setStage(backupId, stageLog, 'COMPRESSING', 'COMPLETED', `${(compressed.length / 1024).toFixed(1)} KB gzip.`);

      currentStage = 'CHECKSUM';
      stageLog = await this.setStage(backupId, stageLog, 'CHECKSUM', 'RUNNING');
      const checksum = createHash('sha256').update(compressed as any).digest('hex');
      stageLog = await this.setStage(backupId, stageLog, 'CHECKSUM', 'COMPLETED', checksum);

      currentStage = 'STORING';
      stageLog = await this.setStage(backupId, stageLog, 'STORING', 'RUNNING');
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const safeCode = String(payload.metadata.schoolCode || 'school').replace(/[^a-zA-Z0-9_-]/g, '');
      const encrypted = isBackupEncryptionEnabled();
      const storedBuffer = encrypted ? encryptBuffer(compressed as any) : (compressed as any);
      const filename = `${safeCode}-backup-${stamp}.json.gz${encrypted ? '.enc' : ''}`;
      let fileAssetId: string | null = null;
      let filePath: string | null = null;
      try {
        const asset = await this.storage.serverStore(schoolId, {
          purpose: 'SCHOOL_BACKUP',
          fileName: filename,
          mimeType: 'application/octet-stream',
          buffer: storedBuffer as any,
          ownerUserId: actorId || null,
        });
        fileAssetId = asset.id;
      } catch (error: any) {
        this.logger.warn(
          `Backup ${backupId} could not be stored in object storage (${error?.message || error}); falling back to the backup directory.`,
        );
      }
      if (!fileAssetId) {
        const dir = this.schoolDir(schoolId);
        await fs.mkdir(dir, { recursive: true });
        filePath = join(dir, filename);
        await fs.writeFile(filePath, storedBuffer as any);
      }
      const sizeBytes = (storedBuffer as any).length;
      await this.prisma.schoolBackup.update({
        where: { id: backupId },
        data: { filename, fileAssetId, sizeBytes, checksumSha256: checksum, counts: counts as any },
      });
      stageLog = await this.setStage(
        backupId,
        stageLog,
        'STORING',
        'COMPLETED',
        fileAssetId
          ? `${filename} (object storage${encrypted ? ', AES-256-GCM encrypted' : ''})`
          : `${filename}${encrypted ? ' (AES-256-GCM encrypted)' : ''}`,
      );

      currentStage = 'VERIFYING';
      stageLog = await this.setStage(backupId, stageLog, 'VERIFYING', 'RUNNING');
      const stored = fileAssetId
        ? await this.storage.readAssetBufferForServer(schoolId, fileAssetId, 'ORIGINAL')
        : await fs.readFile(filePath!);
      if (!stored) throw new Error('Stored backup could not be read back from object storage.');
      const decryptedStored = decryptBuffer(stored, encrypted);
      const storedChecksum = createHash('sha256').update(decryptedStored as any).digest('hex');
      if (storedChecksum !== checksum) throw new Error('Stored backup checksum does not match the generated checksum.');
      const restored = JSON.parse(Buffer.from(await (gunzipAsync as any)(decryptedStored)).toString('utf8'));
      if (restored?.metadata?.schoolId !== schoolId || restored?.metadata?.format !== 'schoolma-school-backup') {
        throw new Error('Stored backup failed integrity verification.');
      }
      stageLog = await this.setStage(backupId, stageLog, 'VERIFYING', 'COMPLETED', 'Checksum and decompression verified.');

      currentStage = 'COMPLETED';
      stageLog = await this.setStage(backupId, stageLog, 'COMPLETED', 'COMPLETED', 'Backup completed successfully.');
      const completedAt = new Date();
      await this.prisma.schoolBackup.update({
        where: { id: backupId },
        data: {
          status: 'COMPLETED',
          currentStage: 'COMPLETED',
          completedAt,
          stageLog: stageLog as any,
        },
      });

      await this.audit.log({
        userId: actorId,
        schoolId,
        action: 'SCHOOL_BACKUP_COMPLETED',
        module: 'BACKUPS',
        resourceId: backupId,
        metadata: { filename, fileAssetId, sizeBytes, checksumSha256: checksum, datasets: Object.keys(counts).length },
      });

      await this.pruneOldBackups(schoolId, backupId, actorId).catch((error) => {
        this.logger.warn(`Retention prune after backup ${backupId} failed: ${error?.message || error}`);
      });
    } catch (error: any) {
      const message = String(error?.message || error).slice(0, 1000);
      this.logger.error(`School backup ${backupId} failed: ${message}`);
      const failedLog = stageLog.map((entry) => ({ ...entry }));
      const entry = failedLog.find((item) => item.stage === currentStage);
      if (entry) {
        entry.status = 'FAILED';
        entry.completedAt = new Date().toISOString();
        entry.detail = message;
      }
      await this.prisma.schoolBackup
        .update({
          where: { id: backupId },
          data: {
            status: 'FAILED',
            currentStage,
            errorMessage: message,
            stageLog: failedLog as any,
          },
        })
        .catch(() => undefined);
      await this.audit
        .log({
          userId: actorId,
          schoolId,
          action: 'SCHOOL_BACKUP_FAILED',
          module: 'BACKUPS',
          resourceId: backupId,
          metadata: { stage: currentStage, error: message },
        })
        .catch(() => undefined);
    }
  }

  async download(schoolId: string, id: string) {
    const backup = await this.prisma.schoolBackup.findFirst({ where: { id, schoolId } });
    if (!backup) throw new NotFoundException('Backup not found.');
    if (backup.status !== 'COMPLETED' || !backup.filename) {
      throw new BadRequestException('This backup is not ready for download yet.');
    }
    const stored = await this.readStoredBackup(backup);
    if (!stored) throw new NotFoundException('The backup file is missing from storage.');
    const encrypted = backup.filename.endsWith('.enc');
    const buffer = decryptBuffer(stored, encrypted);
    return { buffer, filename: backup.filename.replace(/\.enc$/, ''), sizeBytes: buffer.length };
  }

  private async readStoredBackup(backup: { fileAssetId?: string | null; filename?: string | null; schoolId: string }) {
    if (backup.fileAssetId) {
      return this.storage.readAssetBufferForServer(backup.schoolId, backup.fileAssetId, 'ORIGINAL');
    }
    if (!backup.filename) return null;
    try {
      return await fs.readFile(join(this.schoolDir(backup.schoolId), backup.filename));
    } catch {
      return null;
    }
  }

  async deleteBackup(schoolId: string, id: string, actorId: string) {
    const backup = await this.prisma.schoolBackup.findFirst({ where: { id, schoolId } });
    if (!backup) throw new NotFoundException('Backup not found.');
    if (['PENDING', 'RUNNING'].includes(backup.status)) {
      throw new BadRequestException('An in-progress backup cannot be deleted yet.');
    }
    await this.prisma.schoolBackup.delete({ where: { id: backup.id } });
    if (backup.filename) {
      await fs.unlink(join(this.schoolDir(schoolId), backup.filename)).catch(() => undefined);
    }
    if (backup.fileAssetId) {
      await this.storage.retireIfUnreferenced(schoolId, backup.fileAssetId, 0);
    }
    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'SCHOOL_BACKUP_DELETED',
      module: 'BACKUPS',
      resourceId: backup.id,
      metadata: { filename: backup.filename, fileAssetId: backup.fileAssetId },
    });
    return { success: true };
  }

  private async pruneOldBackups(schoolId: string, keepBackupId: string, actorId?: string) {
    const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
    const stale = await this.prisma.schoolBackup.findMany({
      where: { schoolId, id: { not: keepBackupId }, createdAt: { lt: cutoff } },
      select: { id: true, filename: true, fileAssetId: true },
    });
    if (stale.length === 0) return;
    for (const item of stale) {
      if (item.filename) {
        await fs.unlink(join(this.schoolDir(schoolId), item.filename)).catch(() => undefined);
      }
      if (item.fileAssetId) {
        await this.storage
          .retireIfUnreferenced(schoolId, item.fileAssetId, 0)
          .catch(() => undefined);
      }
    }
    await this.prisma.schoolBackup.deleteMany({ where: { id: { in: stale.map((item) => item.id) } } });
    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'SCHOOL_BACKUP_PRUNED',
      module: 'BACKUPS',
      metadata: { pruned: stale.length, retentionDays: RETENTION_DAYS },
    });
  }

  private async readVerifiedPayload(schoolId: string, backupId: string) {
    const backup = await this.prisma.schoolBackup.findFirst({ where: { id: backupId, schoolId } });
    if (!backup) throw new NotFoundException('Backup not found.');
    if (backup.status !== 'COMPLETED' || !backup.filename) {
      throw new BadRequestException('Only completed backups can be reviewed or restored.');
    }
    const stored = await this.readStoredBackup(backup);
    if (!stored) {
      throw new NotFoundException('The backup file is missing from storage.');
    }
    const encrypted = backup.filename.endsWith('.enc');
    const compressed = decryptBuffer(stored, encrypted);
    if (backup.checksumSha256) {
      const actual = createHash('sha256').update(compressed as any).digest('hex');
      if (actual !== backup.checksumSha256) {
        throw new BadRequestException('Backup checksum verification failed. The file may be corrupted.');
      }
    }
    const payload = JSON.parse(Buffer.from(await (gunzipAsync as any)(compressed)).toString('utf8'));
    if (payload?.metadata?.schoolId !== schoolId || payload?.metadata?.format !== 'schoolma-school-backup') {
      throw new BadRequestException('This backup does not belong to the requested school.');
    }
    return { backup, payload, encrypted };
  }

  async restorePreview(schoolId: string, backupId: string) {
    const { backup, payload, encrypted } = await this.readVerifiedPayload(schoolId, backupId);
    const counts: Record<string, number> = payload?.counts || {};
    return {
      backupId: backup.id,
      filename: backup.filename,
      generatedAt: payload?.metadata?.generatedAt || null,
      schoolName: payload?.metadata?.schoolName || null,
      encrypted,
      checksumVerified: true,
      datasets: Object.keys(counts).length,
      records: Object.values(counts).reduce((sum, value) => sum + (value || 0), 0),
      counts,
      destructive: true,
      warning:
        'Restoring replaces current school-scoped operational records with the state captured in this backup. Records created after the backup was taken will be removed. User accounts, roles and permissions are merged, never deleted.',
    };
  }

  async restore(schoolId: string, backupId: string, actorId: string, confirm: boolean, reason?: string) {
    if (!confirm) {
      throw new BadRequestException('Restoration must be explicitly confirmed.');
    }
    const { backup, payload } = await this.readVerifiedPayload(schoolId, backupId);
    const data: Record<string, any> = payload?.data || {};

    const datasetModels = new Map<string, string>();
    for (const [key, value] of Object.entries(data)) {
      if (!Array.isArray(value)) continue;
      const modelName = DATASET_KEY_TO_MODEL[key] || key.charAt(0).toUpperCase() + key.slice(1);
      datasetModels.set(key, modelName);
    }

    const ordered = dependencyOrderedModels([...datasetModels.values()]);
    const orderedKeys = ordered
      .map((modelName) => {
        const entry = [...datasetModels.entries()].find(([, name]) => name === modelName);
        return entry ? { key: entry[0], modelName } : null;
      })
      .filter((item): item is { key: string; modelName: string } => item !== null);

    const summary: Record<string, { deleted: number; restored: number }> = {};

    await this.prisma.$transaction(
      async (tx) => {
        for (const { key, modelName } of [...orderedKeys].reverse()) {
          if (GLOBAL_UPSERT_ONLY.has(modelName)) continue;
          if (!modelHasSchoolId(modelName)) continue;
          const delegate = (tx as any)[lowerFirst(modelName)];
          if (!delegate?.deleteMany) continue;
          const result = await delegate.deleteMany({ where: { schoolId } });
          summary[modelName] = { deleted: result.count || 0, restored: 0 };
        }

        for (const { key, modelName } of orderedKeys) {
          const rows: any[] = data[key] || [];
          const delegate = (tx as any)[lowerFirst(modelName)];
          if (!delegate) continue;
          if (rows.length === 0) {
            summary[modelName] = summary[modelName] || { deleted: 0, restored: 0 };
            continue;
          }

          if (modelName === 'School') {
            const schoolRow = coerceRow('School', rows[0] || {});
            if (schoolRow?.id) {
              await delegate.update({ where: { id: schoolRow.id }, data: schoolRow }).catch(() => undefined);
            }
            summary[modelName] = { deleted: 0, restored: 1 };
            continue;
          }

          if (GLOBAL_UPSERT_ONLY.has(modelName)) {
            let restored = 0;
            for (const row of rows) {
              const coerced = coerceRow(modelName, row);
              const where = coerced?.id ? { id: coerced.id } : null;
              if (!where || !delegate.upsert) continue;
              await delegate.upsert({ where, create: coerced, update: coerced }).catch(() => undefined);
              restored += 1;
            }
            summary[modelName] = { deleted: 0, restored };
            continue;
          }

          const coercedRows = rows
            .map((row) => coerceRow(modelName, row))
            .filter((row) => Object.keys(row).length > 0);
          if (coercedRows.length === 0) {
            summary[modelName] = summary[modelName] || { deleted: 0, restored: 0 };
            continue;
          }
          const result = await delegate.createMany({ data: coercedRows, skipDuplicates: true });
          summary[modelName] = {
            deleted: summary[modelName]?.deleted || 0,
            restored: result.count || coercedRows.length,
          };
        }
      },
      { timeout: 120_000, maxWait: 10_000 },
    );

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'SCHOOL_BACKUP_RESTORED',
      module: 'BACKUPS',
      resourceId: backupId,
      metadata: {
        filename: backup.filename,
        generatedAt: payload?.metadata?.generatedAt || null,
        reason: reason || null,
        summary,
      },
    });

    return {
      backupId,
      filename: backup.filename,
      restoredAt: new Date().toISOString(),
      summary,
    };
  }

  async runScheduledBackups() {
    const schools = await this.prisma.school.findMany({ select: { id: true } });
    let started = 0;
    for (const school of schools) {
      try {
        const setting = await this.prisma.schoolSetting.findUnique({
          where: { schoolId_key: { schoolId: school.id, key: 'backup' } },
        });
        const config = (setting?.value || {}) as any;
        const schedule = config?.autoSchedule;
        if (!schedule?.enabled) continue;
        const frequency = String(schedule.frequency || 'DAILY').toUpperCase();
        const minAgeDays = frequency === 'MONTHLY' ? 28 : frequency === 'WEEKLY' ? 6 : 1;
        const cutoff = new Date(Date.now() - minAgeDays * 24 * 60 * 60 * 1000);
        const recent = await this.prisma.schoolBackup.findFirst({
          where: { schoolId: school.id, status: 'COMPLETED', createdAt: { gte: cutoff } },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        });
        if (recent) continue;
        await this.start(school.id).catch((error) => {
          this.logger.warn(`Scheduled backup for school ${school.id} failed: ${error?.message || error}`);
        });
        started += 1;
      } catch (error: any) {
        this.logger.warn(`Scheduled backup check for school ${school.id} failed: ${error?.message || error}`);
      }
    }
    return { started };
  }
}
