import { Body, Controller, Get, Post, Query, Req, Res } from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator';
import { BiometricService, DevicePunchInput } from './biometric.service';

/** Reads ZKTeco's ATTLOG tab-separated payload. */
export function parseAdmsAttendance(text: string): DevicePunchInput[] {
  const punches: DevicePunchInput[] = [];

  for (const rawLine of String(text ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^(ATTLOG|OPERLOG|USERINFO|FP|FACE|BIOPHOTO|OPTIONS?)\b/i.test(line)) continue;

    const [pin, timestamp, status, verify] = line.split('\t');
    if (!pin || !timestamp) continue;

    punches.push({
      deviceUserId: pin.trim(),
      punchedAt: timestamp.trim(),
      direction:
        status?.trim() === '0'
          ? 'IN'
          : status?.trim() === '1'
            ? 'OUT'
            : ('AUTO' as const),
      verifyType: Number.isFinite(Number(verify)) ? Number(verify) : undefined,
    });

    if (punches.length >= 500) break;
  }

  return punches;
}

/**
 * Minimal ZKTeco ADMS/push listener.
 *
 * Devices are authenticated by the serial number registered in SchooMA (the
 * same `SN` the firmware sends), optionally combined with the device token in
 * the handshake URL. `/iclock/*` is rewritten to this controller in main.ts so
 * the firmware's fixed path works without extra configuration.
 */
@Public()
@Controller('attendance/biometric/iclock')
export class BiometricAdmsController {
  constructor(private readonly biometrics: BiometricService) {}

  private serial(query: any): string {
    return String(query?.SN ?? query?.sn ?? '').trim();
  }

  private tokenFrom(query: any, req?: any): string | undefined {
    return (
      query?.token ??
      query?.Token ??
      req?.headers?.['x-device-token'] ??
      req?.headers?.['X-Device-Token']
    );
  }

  private async deviceOrNull(query: any, req?: any) {
    try {
      return await this.biometrics.resolveDeviceBySerial(
        this.serial(query),
        this.tokenFrom(query, req),
      );
    } catch {
      await this.biometrics.logUnauthorizedDeviceAttempt(
        this.serial(query),
        req?.ip,
        'adms',
      );
      return null;
    }
  }

  @Get('cdata')
  async handshake(@Query() query: any, @Req() req: any, @Res() res: any) {
    const device = await this.deviceOrNull(query, req);
    if (!device) {
      return res.type('text/plain').status(200).send('ERROR: DEVICE_NOT_REGISTERED');
    }

    await this.biometrics.touchDevice(device.id);

    const lines = [
      `GET OPTION FROM: ${device.serialNumber}`,
      'Stamp=99999',
      'OpStamp=99999',
      'ErrorDelay=30',
      'Delay=10',
      'TransTimes=00:00;14:05',
      'TransInterval=1',
      'TransFlag=TransData AttLog OpLog',
      'TimeZone=0',
      'Realtime=1',
      'Encrypt=0',
    ];

    return res.type('text/plain').status(200).send(lines.join('\n'));
  }

  @Post('cdata')
  async push(
    @Query() query: any,
    @Body() body: any,
    @Req() req: any,
    @Res() res: any,
  ) {
    const device = await this.deviceOrNull(query, req);
    if (!device) {
      return res.type('text/plain').status(200).send('ERROR: DEVICE_NOT_REGISTERED');
    }

    const table = String(query?.table ?? query?.Table ?? '').toUpperCase();
    const text =
      typeof body === 'string'
        ? body
        : Buffer.isBuffer(body)
          ? body.toString('utf8')
          : String(body ?? '');

    if (table === 'ATTLOG' || (!table && /\d{4}-\d{2}-\d{2}/.test(text))) {
      const punches = parseAdmsAttendance(text);
      if (punches.length) {
        await this.biometrics.ingest(device, punches, {
          transport: 'adms',
          ipAddress: req.ip,
        });
      }
      return res.type('text/plain').status(200).send(`OK: ${punches.length}`);
    }

    // OPERLOG, USERINFO and configuration uploads are acknowledged so the
    // device clears its queue; they do not change attendance by themselves.
    await this.biometrics.touchDevice(device.id);
    return res.type('text/plain').status(200).send('OK: 0');
  }

  @Get('getrequest')
  async getRequest(@Query() query: any, @Req() req: any, @Res() res: any) {
    const device = await this.deviceOrNull(query, req);
    if (!device) {
      return res.type('text/plain').status(200).send('ERROR: DEVICE_NOT_REGISTERED');
    }
    await this.biometrics.touchDevice(device.id);
    return res.type('text/plain').status(200).send('OK');
  }

  @Post('devicecmd')
  async deviceCommand(@Query() query: any, @Req() req: any, @Res() res: any) {
    const device = await this.deviceOrNull(query, req);
    if (!device) {
      return res.type('text/plain').status(200).send('ERROR: DEVICE_NOT_REGISTERED');
    }
    await this.biometrics.touchDevice(device.id);
    return res.type('text/plain').status(200).send('OK');
  }

  @Get('ping')
  ping(@Res() res: any) {
    return res.type('text/plain').status(200).send('OK');
  }
}
