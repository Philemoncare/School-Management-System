import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import {
  CompleteStorageUploadDto,
  InitStorageUploadDto,
  ReplaceStorageAssetDto,
  StorageDownloadUrlDto,
  UpdateStorageAssetDto,
} from './dto/storage.dto';
import { StorageConfigService } from './storage.config';
import { StorageService } from './storage.service';
import { verifyLocalStorageToken } from './providers/local-storage-token';
import { LocalStorageProvider } from './providers/local-storage.provider';

const MAX_LOCAL_UPLOAD_BYTES = 25 * 1024 * 1024;

async function readRawBody(req: Request, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req as any) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > maxBytes) {
      throw new BadRequestException('Uploaded file exceeds the allowed size limit.');
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks as any);
}

@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
@Controller('storage')
export class StorageController {
  constructor(
    private readonly storage: StorageService,
    private readonly configService: StorageConfigService,
    private readonly localProvider: LocalStorageProvider,
  ) {}

  @Post('uploads/init')
  initUpload(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Body() dto: InitStorageUploadDto,
  ) {
    if (!schoolId) throw new BadRequestException('School context is required.');
    return this.storage.initUpload(schoolId, user, dto);
  }

  @Post('uploads/:assetId/complete')
  completeUpload(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Param('assetId') assetId: string,
    @Body() _dto: CompleteStorageUploadDto,
  ) {
    return this.storage.completeUpload(schoolId, user, assetId);
  }

  @Get('assets/:assetId')
  getAsset(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Param('assetId') assetId: string,
    @Query('variant') variant?: string,
  ) {
    return this.storage.getAsset(schoolId, user, assetId, variant);
  }

  @Get('assets/:assetId/download-url')
  downloadUrl(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Param('assetId') assetId: string,
    @Query() query: StorageDownloadUrlDto,
  ) {
    return this.storage.createDownloadUrl(
      schoolId,
      user,
      assetId,
      query.disposition === 'inline' ? 'inline' : 'attachment',
    );
  }

  @Post('assets/:assetId/replace')
  replaceAsset(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Param('assetId') assetId: string,
    @Body() dto: ReplaceStorageAssetDto,
  ) {
    return this.storage.initReplacement(schoolId, user, assetId, dto);
  }

  @Patch('assets/:assetId')
  updateAsset(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Param('assetId') assetId: string,
    @Body() dto: UpdateStorageAssetDto,
  ) {
    return this.storage.updateAsset(schoolId, user, assetId, dto);
  }

  @Delete('assets/:assetId')
  deleteAsset(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Param('assetId') assetId: string,
  ) {
    return this.storage.deleteAsset(schoolId, user, assetId);
  }

  /**
   * Local development/testing object store endpoint. It verifies a short-lived
   * HMAC token and stores the bytes on disk. Production uses presigned R2 URLs
   * and never routes uploads or downloads through this server.
   */
  @Public()
  @Put('local/upload')
  async localUpload(
    @Query('token') token: string,
    @Req() req: Request,
    @Headers('content-type') contentType: string,
  ) {
    const config = this.configService.get();
    if (config.provider !== 'local') {
      throw new BadRequestException('Local storage endpoint is disabled.');
    }
    const parsed = verifyLocalStorageToken(token, config.localSigningSecret, 'put');
    if (!parsed) throw new BadRequestException('Upload URL is invalid or has expired.');
    const expectedType = (parsed.contentType || '').split(';')[0].trim().toLowerCase();
    const actualType = String(contentType || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (expectedType && actualType && expectedType !== actualType) {
      throw new BadRequestException('Upload content type does not match the signed request.');
    }
    const body = await readRawBody(req, Math.min(MAX_LOCAL_UPLOAD_BYTES, config.requestMaxBytes));
    if (!body.length) throw new BadRequestException('Uploaded file is empty.');
    await this.localProvider.putObject({
      bucket: parsed.bucket,
      key: parsed.key,
      body,
      contentType: parsed.contentType || actualType || 'application/octet-stream',
    });
    return { success: true };
  }

  @Public()
  @Get('local/object')
  async localObject(
    @Query('token') token: string,
    @Res() res: Response,
    @Req() req: Request,
  ) {
    const config = this.configService.get();
    if (config.provider !== 'local') {
      throw new BadRequestException('Local storage endpoint is disabled.');
    }
    const parsed = verifyLocalStorageToken(token, config.localSigningSecret, 'get');
    if (!parsed) throw new BadRequestException('Download URL is invalid or has expired.');

    let data: Buffer;
    try {
      data = await this.localProvider.getObject(parsed.bucket, parsed.key);
    } catch {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', parsed.contentType || 'application/octet-stream');
    res.setHeader('Content-Length', String(data.length));
    if (parsed.cacheControl) res.setHeader('Cache-Control', parsed.cacheControl);
    if (parsed.contentDisposition) {
      res.setHeader('Content-Disposition', parsed.contentDisposition);
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method === 'HEAD') {
      res.status(200).end();
      return;
    }
    res.status(200).send(data);
  }
}
