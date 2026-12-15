import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { PLATFORM_READ_ROLES, PLATFORM_SUPER_ROLES } from '../auth/platform-roles';

const CONFIG_KEY = 'attendance.biometric_config';
const ONLINE_WINDOW_MS = 15 * 60 * 1000;

export const DEFAULT_BIOMETRIC_MODELS = [
  {
    key: 'zkteco-adms-push',
    vendor: 'ZKTeco',
    model: 'K40 / K50 / C3 / F18 (ADMS firmware)',
    protocol: 'ADMS push (/iclock/cdata)',
    status: 'SUPPORTED',
    notes:
      'Firmware must support ADMS/Cloud Server push. Confirm the Cloud Server Setting menu and firmware build before purchase; base models without ADMS need the generic JSON push path.',
  },
  {
    key: 'zkteco-json-gateway',
    vendor: 'ZKTeco',
    model: 'Any TCP/IP model via local gateway or SDK bridge',
    protocol: 'JSON push POST /attendance/biometric/punch',
    status: 'SUPPORTED',
    notes:
      'Use a local middleware/gateway that reads the device log using the vendor SDK and posts signed device-token JSON. SchooMA never stores raw fingerprint images.',
  },
  {
    key: 'generic-json-device',
    vendor: 'Other',
    model: 'Protocol-adaptable JSON pusher',
    protocol: 'JSON push POST /attendance/biometric/punch',
    status: 'SUPPORTED',
    notes:
      'Any reader or IoT gateway that can POST device user ID and timestamp with an x-device-token header.',
  },
];

const DEFAULT_CONFIG = {
  models: DEFAULT_BIOMETRIC_MODELS,
  integration: {
    protocols: ['ADMS', 'JSON'],
    admsPath: '/iclock',
    tokenRequired: true,
    allowSerialOnlyFallback: false,
    requireEnrollmentConsent: true,
    onlineWindowMinutes: 15,
    defaultRetentionDays: 365,
    realtimePush: true,
    offlineQueueSupported: true,
  },
};

function clockMinutes(value?: string | null): number | null {
  const match = String(value ?? '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function connectivityFor(device: any, onlineSince: number) {
  if (device.status !== 'ACTIVE') return 'DISABLED';
  if (device.lastSyncStatus === 'SYNCING') return 'SYNCHRONIZING';
  if (device.lastSeenAt && new Date(device.lastSeenAt).getTime() >= onlineSince) return 'ONLINE';
  return 'OFFLINE';
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...PLATFORM_READ_ROLES)
@Controller('super-admin/attendance/biometric')
export class SuperAdminBiometricController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async readConfig() {
    const setting = await this.prisma.platformSetting.findUnique({ where: { key: CONFIG_KEY } });
    const value = (setting?.value as any) || {};
    return {
      models: Array.isArray(value.models) && value.models.length ? value.models : DEFAULT_BIOMETRIC_MODELS,
      integration: { ...DEFAULT_CONFIG.integration, ...(value.integration || {}) },
      updatedAt: setting?.updatedAt ?? null,
    };
  }

  @Get('overview')
  async overview() {
    const onlineSince = Date.now() - ONLINE_WINDOW_MS;
    const [devices, schools, todayPunches, statusCounts, syncErrorCount, recentErrors] =
      await Promise.all([
        this.prisma.biometricDevice.findMany({
          select: {
            id: true,
            schoolId: true,
            status: true,
            lastSeenAt: true,
            lastSyncAt: true,
            lastSyncStatus: true,
            lastError: true,
            lastErrorAt: true,
            school: { select: { id: true, name: true, code: true } },
          },
        }),
        this.prisma.school.count(),
        this.prisma.biometricPunch.count({
          where: { punchedAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
        }),
        this.prisma.biometricPunch.groupBy({
          by: ['status'],
          where: { punchedAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
          _count: { _all: true },
        }),
        (this.prisma as any).biometricSyncLog?.count
          ? (this.prisma as any).biometricSyncLog
              .count({
                where: {
                  status: { in: ['FAILED', 'PARTIAL'] },
                  createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
                },
              })
              .catch(() => 0)
          : Promise.resolve(0),
        (this.prisma as any).biometricSyncLog?.findMany
          ? (this.prisma as any).biometricSyncLog
              .findMany({
                where: { status: { in: ['FAILED', 'PARTIAL'] } },
                orderBy: { createdAt: 'desc' },
                take: 10,
                include: {
                  school: { select: { id: true, name: true, code: true } },
                  device: { select: { id: true, name: true, serialNumber: true } },
                },
              })
              .catch(() => [])
          : Promise.resolve([]),
      ]);

    const connectivityCounts = { online: 0, offline: 0, syncing: 0, disabled: 0 };
    const bySchool = new Map<
      string,
      { schoolId: string; schoolName: string; devices: number; online: number; errors: number }
    >();
    for (const device of devices) {
      const connectivity = connectivityFor(device, onlineSince);
      if (connectivity === 'ONLINE') connectivityCounts.online += 1;
      else if (connectivity === 'SYNCHRONIZING') connectivityCounts.syncing += 1;
      else if (connectivity === 'DISABLED') connectivityCounts.disabled += 1;
      else connectivityCounts.offline += 1;

      const entry = bySchool.get(device.schoolId) ?? {
        schoolId: device.schoolId,
        schoolName: device.school.name,
        devices: 0,
        online: 0,
        errors: 0,
      };
      entry.devices += 1;
      if (connectivity === 'ONLINE') entry.online += 1;
      if (device.lastError) entry.errors += 1;
      bySchool.set(device.schoolId, entry);
    }

    const punchByStatus = Object.fromEntries(statusCounts.map((row) => [row.status, row._count._all]));

    return {
      devices: {
        total: devices.length,
        active: devices.filter((device) => device.status === 'ACTIVE').length,
        ...connectivityCounts,
        withErrors: devices.filter((device) => Boolean(device.lastError)).length,
      },
      schools: {
        total: schools,
        withDevices: bySchool.size,
      },
      punchesLast24h: todayPunches,
      punchStatusLast24h: punchByStatus,
      syncErrorsLast24h: syncErrorCount,
      recentErrors,
      schoolBreakdown: Array.from(bySchool.values()).sort((a, b) =>
        a.schoolName.localeCompare(b.schoolName),
      ),
    };
  }

  @Get('devices')
  async listDevices(
    @Query('schoolId') schoolId?: string,
    @Query('connectivity') connectivityFilter?: string,
    @Query('search') search?: string,
    @Query('take') take?: string,
  ) {
    const onlineSince = Date.now() - ONLINE_WINDOW_MS;
    const limit = Math.min(300, Math.max(1, Number(take) || 100));
    const devices = await this.prisma.biometricDevice.findMany({
      where: {
        ...(schoolId ? { schoolId } : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { serialNumber: { contains: search, mode: 'insensitive' } },
                { location: { contains: search, mode: 'insensitive' } },
                { school: { name: { contains: search, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: {
        school: { select: { id: true, name: true, code: true, status: true } },
        _count: { select: { enrollments: true, punches: true, syncLogs: true } },
      },
      orderBy: [{ school: { name: 'asc' } }, { name: 'asc' }],
      take: limit,
    });

    const filtered = connectivityFilter
      ? devices.filter(
          (device) =>
            connectivityFor(device, onlineSince) ===
            connectivityFilter.trim().toUpperCase(),
        )
      : devices;

    return filtered.map(({ apiToken, ...device }) => ({
      ...device,
      connectivity: connectivityFor(device, onlineSince),
      tokenHint: `${String(apiToken ?? '').slice(0, 4)}…${String(apiToken ?? '').slice(-4)}`,
    }));
  }

  @Get('devices/:id')
  async getDevice(@Param('id') id: string) {
    const onlineSince = Date.now() - ONLINE_WINDOW_MS;
    const device = await this.prisma.biometricDevice.findFirst({
      where: { id },
      include: {
        school: { select: { id: true, name: true, code: true, status: true } },
        _count: { select: { enrollments: true, punches: true, syncLogs: true } },
      },
    });
    if (!device) throw new NotFoundException('Biometric device not found');
    const { apiToken, ...safe } = device as any;

    const [syncLogs, recentPunches] = await Promise.all([
      (this.prisma as any).biometricSyncLog?.findMany
        ? (this.prisma as any).biometricSyncLog
            .findMany({
              where: { deviceId: id },
              orderBy: { createdAt: 'desc' },
              take: 25,
            })
            .catch(() => [])
        : Promise.resolve([]),
      this.prisma.biometricPunch.findMany({
        where: { deviceId: id },
        orderBy: { punchedAt: 'desc' },
        take: 25,
        include: {
          student: { select: { id: true, firstName: true, lastName: true, studentNumber: true } },
        },
      }),
    ]);

    return {
      ...safe,
      connectivity: connectivityFor(device, onlineSince),
      tokenHint: `${String(apiToken ?? '').slice(0, 4)}…${String(apiToken ?? '').slice(-4)}`,
      syncLogs,
      recentPunches,
    };
  }

  @Get('logs')
  async listLogs(
    @Query('schoolId') schoolId?: string,
    @Query('deviceId') deviceId?: string,
    @Query('status') status?: string,
    @Query('event') event?: string,
    @Query('take') take?: string,
  ) {
    const delegate = (this.prisma as any).biometricSyncLog;
    if (!delegate?.findMany) return [];
    const limit = Math.min(300, Math.max(1, Number(take) || 100));
    return delegate.findMany({
      where: {
        ...(schoolId ? { schoolId } : {}),
        ...(deviceId ? { deviceId } : {}),
        ...(status ? { status: status.trim().toUpperCase() } : {}),
        ...(event ? { event: event.trim().toUpperCase() } : {}),
      },
      include: {
        school: { select: { id: true, name: true, code: true } },
        device: { select: { id: true, name: true, serialNumber: true, location: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }

  @Get('punches')
  async listPunches(
    @Query('schoolId') schoolId?: string,
    @Query('deviceId') deviceId?: string,
    @Query('status') status?: string,
    @Query('take') take?: string,
  ) {
    const limit = Math.min(300, Math.max(1, Number(take) || 100));
    const allowed = ['PROCESSED', 'UNMATCHED', 'IGNORED', 'DUPLICATE', 'FAILED'];
    const statusFilter = status?.trim().toUpperCase();
    return this.prisma.biometricPunch.findMany({
      where: {
        ...(schoolId ? { schoolId } : {}),
        ...(deviceId ? { deviceId } : {}),
        ...(statusFilter && allowed.includes(statusFilter) ? { status: statusFilter as any } : {}),
      },
      include: {
        school: { select: { id: true, name: true, code: true } },
        device: { select: { id: true, name: true, serialNumber: true } },
        student: { select: { id: true, firstName: true, lastName: true, studentNumber: true } },
      },
      orderBy: { punchedAt: 'desc' },
      take: limit,
    });
  }

  @Get('settings')
  async getSettings() {
    const [config, schools] = await Promise.all([
      this.readConfig(),
      this.prisma.school.findMany({
        select: {
          id: true,
          name: true,
          code: true,
          timezone: true,
          attendanceOpeningTime: true,
          attendanceStartTime: true,
          attendanceClosingTime: true,
          attendanceDeadlineTime: true,
          attendanceAutoAbsentEnabled: true,
          biometricDataRetentionDays: true,
        },
        orderBy: { name: 'asc' },
      }),
    ]);
    return {
      ...config,
      environment: {
        admsSerialOnlyFallbackEnabled:
          String(process.env.BIOMETRIC_ADMS_ALLOW_SERIAL_ONLY || '').toLowerCase() === 'true',
        admsPublicPath: '/iclock',
        jsonPushPath: '/api/v1/attendance/biometric/punch',
      },
      schools: schools.map((school) => ({
        ...school,
        deadlineMinutes: clockMinutes(school.attendanceDeadlineTime),
      })),
    };
  }

  @Put('settings')
  @Roles(...PLATFORM_SUPER_ROLES)
  async updateSettings(@Body() body: any, @CurrentUser() user: any) {
    if (!body || typeof body !== 'object') {
      throw new BadRequestException('Settings payload is required.');
    }
    const current = await this.readConfig();

    let models = current.models;
    if (body.models !== undefined) {
      if (!Array.isArray(body.models)) {
        throw new BadRequestException('models must be an array.');
      }
      models = body.models.slice(0, 50).map((entry: any, index: number) => {
        if (!entry || typeof entry !== 'object') {
          throw new BadRequestException(`models[${index}] must be an object.`);
        }
        const key = String(entry.key ?? '').trim();
        const vendor = String(entry.vendor ?? '').trim();
        const model = String(entry.model ?? '').trim();
        const protocol = String(entry.protocol ?? '').trim();
        if (!key || !vendor || !model || !protocol) {
          throw new BadRequestException(
            `models[${index}] requires key, vendor, model and protocol.`,
          );
        }
        const status = String(entry.status ?? 'SUPPORTED').toUpperCase();
        if (!['SUPPORTED', 'BETA', 'UNSUPPORTED', 'NEEDS_FIRMWARE'].includes(status)) {
          throw new BadRequestException(`models[${index}] has an invalid status.`);
        }
        return {
          key,
          vendor,
          model,
          protocol,
          status,
          notes: entry.notes ? String(entry.notes).slice(0, 500) : '',
        };
      });
    }

    const integrationInput =
      body.integration && typeof body.integration === 'object' ? body.integration : {};
    const integration = { ...current.integration } as any;
    for (const key of [
      'tokenRequired',
      'allowSerialOnlyFallback',
      'requireEnrollmentConsent',
      'realtimePush',
      'offlineQueueSupported',
    ]) {
      if (integrationInput[key] !== undefined) {
        integration[key] = Boolean(integrationInput[key]);
      }
    }
    if (integrationInput.onlineWindowMinutes !== undefined) {
      const value = Number(integrationInput.onlineWindowMinutes);
      if (!Number.isFinite(value) || value < 1 || value > 240) {
        throw new BadRequestException('onlineWindowMinutes must be between 1 and 240.');
      }
      integration.onlineWindowMinutes = Math.round(value);
    }
    if (integrationInput.defaultRetentionDays !== undefined) {
      const value = Number(integrationInput.defaultRetentionDays);
      if (!Number.isFinite(value) || value < 30 || value > 3650) {
        throw new BadRequestException('defaultRetentionDays must be between 30 and 3650.');
      }
      integration.defaultRetentionDays = Math.round(value);
    }
    if (Array.isArray(integrationInput.protocols)) {
      integration.protocols = integrationInput.protocols
        .map((entry: any) => String(entry).trim().toUpperCase())
        .filter(Boolean)
        .slice(0, 10);
    }
    if (integrationInput.admsPath !== undefined) {
      const path = String(integrationInput.admsPath ?? '').trim();
      if (!path.startsWith('/') || path.length > 64) {
        throw new BadRequestException('admsPath must start with "/".');
      }
      integration.admsPath = path;
    }

    const value = { models, integration };
    const existing = await this.prisma.platformSetting.findUnique({ where: { key: CONFIG_KEY } });
    if (existing) {
      await this.prisma.platformSetting.update({ where: { key: CONFIG_KEY }, data: { value } });
    } else {
      await this.prisma.platformSetting.create({
        data: {
          key: CONFIG_KEY,
          value,
          description: 'Supported biometric device models and integration settings',
        },
      });
    }
    await this.prisma.platformSettingVersion.create({
      data: {
        platformSettingKey: CONFIG_KEY,
        value,
        changeReason: 'Updated biometric integration configuration',
        createdById: user.id,
      },
    });
    await this.audit.log({
      userId: user.id,
      action: 'BIOMETRIC_INTEGRATION_SETTINGS_UPDATED',
      module: 'ATTENDANCE',
      resourceId: CONFIG_KEY,
      metadata: { modelCount: models.length, integration },
    });

    return this.readConfig();
  }
}
