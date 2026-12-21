import { BadRequestException } from '@nestjs/common';
import { promises as fs } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { PrismaService } from '../src/prisma/prisma.service';
import { SchoolBackupsService } from '../src/backups/school-backups.service';

async function waitForBackup(prisma: PrismaService, backupId: string, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const backup = await prisma.schoolBackup.findUnique({ where: { id: backupId } });
    if (backup && (backup.status === 'COMPLETED' || backup.status === 'FAILED')) return backup;
    if (Date.now() > deadline) throw new Error(`Backup ${backupId} did not finish in time.`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

describe('School Backup Restore, Encryption & Retention (Integration)', () => {
  let prisma: PrismaService;
  let auditCalls: any[];
  let service: SchoolBackupsService;

  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const backupDir = join(tmpdir(), `schoolma-backup-test-${unique}`);
  let schoolId: string;

  beforeAll(async () => {
    process.env.BACKUP_DIRECTORY = backupDir;
    process.env.BACKUP_RETENTION_DAYS = '30';

    prisma = new PrismaService();
    await prisma.$connect();

    auditCalls = [];
    const auditMock = {
      log: jest.fn(async (entry: any) => {
        auditCalls.push(entry);
        return undefined as any;
      }),
    };

    const assetBlobs = new Map<string, Buffer>();
    const storageMock = {
      serverStore: jest.fn(async (_schoolId: string, input: any) => {
        const id = `asset-${assetBlobs.size + 1}-${Math.random().toString(36).slice(2, 8)}`;
        assetBlobs.set(id, Buffer.from(input.buffer));
        return { id };
      }),
      readAssetBufferForServer: jest.fn(async (_schoolId: string, assetId: string) =>
        assetBlobs.get(assetId) ?? null,
      ),
      retireIfUnreferenced: jest.fn(async (_schoolId: string, assetId: string) => {
        assetBlobs.delete(assetId);
        return true;
      }),
    };
    service = new SchoolBackupsService(prisma, auditMock as any, storageMock as any);

    const school = await prisma.school.create({
      data: {
        name: `Backup Restore Academy ${unique}`,
        code: `BKR-${unique}`,
        slug: `bkr-${unique}`,
        address: '1 Test Road',
        phone: '+233300000001',
        email: `info.${unique}@backup.test`,
        currency: 'GHS',
        status: 'ACTIVE',
      },
    });
    schoolId = school.id;

    await prisma.student.create({
      data: {
        schoolId,
        firstName: 'Ama',
        lastName: 'Original',
        studentNumber: `BK-STD-1-${unique}`,
        admissionDate: new Date('2025-01-10'),
        dateOfBirth: new Date('2010-05-05'),
      },
    });
    await prisma.student.create({
      data: {
        schoolId,
        firstName: 'Kofi',
        lastName: 'Original',
        studentNumber: `BK-STD-2-${unique}`,
        admissionDate: new Date('2025-01-11'),
        dateOfBirth: new Date('2011-06-06'),
      },
    });
    await prisma.schoolSetting.create({
      data: {
        schoolId,
        key: 'theme',
        value: { color: 'blue', darkMode: false },
      },
    });
  });

  afterAll(async () => {
    if (schoolId) {
      await prisma.student.deleteMany({ where: { schoolId } }).catch(() => undefined);
      await prisma.schoolSetting.deleteMany({ where: { schoolId } }).catch(() => undefined);
      await prisma.schoolBackup.deleteMany({ where: { schoolId } }).catch(() => undefined);
      await prisma.school.deleteMany({ where: { id: schoolId } }).catch(() => undefined);
    }
    await prisma?.$disconnect();
    await fs.rm(backupDir, { recursive: true, force: true }).catch(() => undefined);
  });

  let backupId: string;
  let backupFilename: string;

  it('creates a completed backup with a verified checksum', async () => {
    const started = await service.start(schoolId);
    backupId = started.id;
    const finished = await waitForBackup(prisma, backupId);
    expect(finished.status).toBe('COMPLETED');
    expect(finished.checksumSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(finished.filename).toBeTruthy();
    backupFilename = finished.filename as string;

    const completionAudit = auditCalls.find((entry) => entry.action === 'SCHOOL_BACKUP_COMPLETED');
    expect(completionAudit).toBeTruthy();
    expect(completionAudit.resourceId).toBe(backupId);
  });

  it('previews the restore without changing any data', async () => {
    const preview = await service.restorePreview(schoolId, backupId);
    expect(preview.destructive).toBe(true);
    expect(preview.checksumVerified).toBe(true);
    expect(preview.counts.Student).toBe(2);
    expect(preview.counts.SchoolSetting).toBe(1);
    expect(typeof preview.encrypted).toBe('boolean');

    const students = await prisma.student.findMany({ where: { schoolId }, orderBy: { studentNumber: 'asc' } });
    expect(students).toHaveLength(2);
  });

  it('refuses to restore without explicit confirmation', async () => {
    await expect(service.restore(schoolId, backupId, 'actor-id', false)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('restores the school to the exact backed-up state', async () => {
    await prisma.student.deleteMany({ where: { schoolId, studentNumber: { endsWith: `BK-STD-2-${unique}` } } });
    await prisma.student.create({
      data: {
        schoolId,
        firstName: 'Added',
        lastName: 'AfterBackup',
        studentNumber: `BK-STD-3-${unique}`,
        admissionDate: new Date('2025-02-01'),
        dateOfBirth: new Date('2012-07-07'),
      },
    });
    await prisma.schoolSetting.update({
      where: { schoolId_key: { schoolId, key: 'theme' } },
      data: { value: { color: 'red', darkMode: true } },
    });
    await prisma.schoolSetting.create({
      data: { schoolId, key: 'extra-setting', value: { anything: true } },
    });

    const beforeStudents = await prisma.student.findMany({ where: { schoolId } });
    expect(beforeStudents.some((s) => s.studentNumber === `BK-STD-2-${unique}`)).toBe(false);
    expect(beforeStudents.some((s) => s.studentNumber === `BK-STD-3-${unique}`)).toBe(true);

    const result = await service.restore(schoolId, backupId, 'actor-id', true, 'integration test');
    expect(result.backupId).toBe(backupId);
    expect(result.summary.Student.deleted).toBeGreaterThan(0);

    const afterStudents = await prisma.student.findMany({ where: { schoolId }, orderBy: { studentNumber: 'asc' } });
    expect(afterStudents).toHaveLength(2);
    expect(afterStudents.map((s) => s.studentNumber)).toEqual(
      expect.arrayContaining([`BK-STD-1-${unique}`, `BK-STD-2-${unique}`]),
    );
    expect(afterStudents.some((s) => s.studentNumber === `BK-STD-3-${unique}`)).toBe(false);

    const theme = await prisma.schoolSetting.findUnique({
      where: { schoolId_key: { schoolId, key: 'theme' } },
    });
    expect(theme?.value).toEqual({ color: 'blue', darkMode: false });

    const extra = await prisma.schoolSetting.findUnique({
      where: { schoolId_key: { schoolId, key: 'extra-setting' } },
    });
    expect(extra).toBeNull();

    const restoreAudit = auditCalls.find((entry) => entry.action === 'SCHOOL_BACKUP_RESTORED');
    expect(restoreAudit).toBeTruthy();
    expect(restoreAudit.resourceId).toBe(backupId);
    expect(restoreAudit.metadata.reason).toBe('integration test');
  });

  it('downloads a decrypted, gunzip-readable copy of the stored backup', async () => {
    const download = await service.download(schoolId, backupId);
    expect(download.filename.endsWith('.enc')).toBe(false);
    expect(download.sizeBytes).toBeGreaterThan(0);
    expect(Buffer.isBuffer(download.buffer)).toBe(true);

    const { gunzip } = await import('zlib');
    const { promisify } = await import('util');
    const gunzipAsync = promisify(gunzip);
    const payload = JSON.parse((await gunzipAsync(download.buffer as any)).toString('utf8'));
    expect(payload.metadata.schoolId).toBe(schoolId);
    expect(payload.metadata.format).toBe('schoolma-school-backup');
  });

  it('prunes backups older than the retention window', async () => {
    const staleFilename = `stale-${unique}.json.gz`;
    const staleDir = join(backupDir, 'schools', schoolId.replace(/[^a-zA-Z0-9_-]/g, ''));
    await fs.mkdir(staleDir, { recursive: true });
    await fs.writeFile(join(staleDir, staleFilename), Buffer.from('not-a-real-backup') as any);

    const stale = await prisma.schoolBackup.create({
      data: {
        schoolId,
        status: 'COMPLETED',
        filename: staleFilename,
        createdAt: new Date(Date.now() - 45 * 24 * 60 * 60 * 1000),
      },
    });

    const started = await service.start(schoolId);
    const finished = await waitForBackup(prisma, started.id);
    expect(finished.status).toBe('COMPLETED');

    const stillExists = await prisma.schoolBackup.findUnique({ where: { id: stale.id } });
    expect(stillExists).toBeNull();

    await expect(fs.stat(join(staleDir, staleFilename))).rejects.toThrow();

    const pruneAudit = auditCalls.find((entry) => entry.action === 'SCHOOL_BACKUP_PRUNED');
    expect(pruneAudit).toBeTruthy();
    expect(pruneAudit.metadata.pruned).toBeGreaterThanOrEqual(1);
  });
});
