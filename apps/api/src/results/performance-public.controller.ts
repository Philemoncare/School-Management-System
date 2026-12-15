import { Controller, Get, Param, Res } from '@nestjs/common';
import { Response } from 'express';
import { Public } from '../auth/decorators/public.decorator';
import { PerformanceService } from './performance.service';

@Controller('public/performance')
export class PerformancePublicController {
  constructor(private readonly performance: PerformanceService) {}

  @Public()
  @Get(':token')
  snapshot(@Param('token') token: string) {
    return this.performance.getPublicSnapshot(token);
  }

  @Public()
  @Get(':token/pdf')
  async pdf(@Param('token') token: string, @Res() res: Response) {
    const { buffer, filename } = await this.performance.getPublicPdf(token);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(buffer);
  }
}
