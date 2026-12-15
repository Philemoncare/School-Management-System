import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  HttpCode,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator';
import { BiometricService } from './biometric.service';

/**
 * Generic JSON push endpoint for middleware, gateways and devices whose
 * firmware cannot speak ZKTeco ADMS. Authentication is the per-device token,
 * never a school API key or a shared platform secret.
 */
@Public()
@Controller('attendance/biometric')
export class BiometricIngestController {
  constructor(private readonly biometrics: BiometricService) {}

  @Post('punch')
  @HttpCode(202)
  async ingest(
    @Headers('x-device-token') token: string | undefined,
    @Headers('x-device-serial') serial: string | undefined,
    @Body() body: any,
    @Req() req: any,
  ) {
    let device: any;
    try {
      device = await this.biometrics.resolveDeviceByToken(token);
    } catch (error) {
      await this.biometrics.logUnauthorizedDeviceAttempt(serial, req.ip, 'json');
      throw error;
    }

    if (serial && String(serial).trim().toUpperCase() !== device.serialNumber) {
      await this.biometrics.logUnauthorizedDeviceAttempt(serial, req.ip, 'json');
      throw new UnauthorizedException('Device serial does not match this token');
    }

    const punches = Array.isArray(body?.punches) ? body.punches : body ? [body] : [];
    if (!punches.length) {
      throw new BadRequestException('Send one punch object or a non-empty `punches` array');
    }
    if (punches.length > 500) {
      throw new BadRequestException('Send at most 500 punches per request');
    }

    return this.biometrics.ingest(device, punches, {
      transport: 'json',
      ipAddress: req.ip,
    });
  }
}
