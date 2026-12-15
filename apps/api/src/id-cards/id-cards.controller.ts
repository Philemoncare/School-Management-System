import { Body, Controller, Get, Param, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { IdCardsService } from './id-cards.service';

@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Controller('id-cards')
@Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR')
export class IdCardsController {
  constructor(private readonly idCardsService: IdCardsService) {}

  @Get('qr/health')
  qrHealth() {
    return this.idCardsService.qrHealth();
  }

  @Get('qr')
  async qr(@Query('data') data: string, @Query('size') size: string, @Res() res: any) {
    const dimension = Number(size);
    const png = await this.idCardsService.generateQr(
      data,
      Number.isFinite(dimension) ? Math.max(64, Math.min(1024, dimension)) : 420,
    );
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-QR-Engine', 'python');
    res.setHeader('Content-Length', png.length);
    res.end(png);
  }

  @Get('template')
  getTemplate(@ActiveSchool() schoolId: string) {
    return this.idCardsService.getTemplate(schoolId);
  }

  @Patch('template')
  updateTemplate(@ActiveSchool() schoolId: string, @Body() body: any, @CurrentUser() user: any) {
    return this.idCardsService.updateTemplate(schoolId, body || {}, user.id);
  }

  @Get('cards')
  listCards(@ActiveSchool() schoolId: string, @Query() query: any, @CurrentUser() user: any) {
    return this.idCardsService.listCards(schoolId, query || {}, user.id);
  }

  @Post('cards/generate')
  generate(@ActiveSchool() schoolId: string, @Body() body: any, @CurrentUser() user: any) {
    return this.idCardsService.generate(schoolId, body || {}, user.id);
  }

  @Get('cards/pdf')
  async downloadCardsPdf(@ActiveSchool() schoolId: string, @Query() query: any, @CurrentUser() user: any, @Res() res: any) {
    const { buffer, filename } = await this.idCardsService.renderCardsPdf(schoolId, query || {}, user.id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', buffer.length);
    res.end(buffer);
  }

  @Get('cards/:id/pdf')
  async downloadSingleCardPdf(@ActiveSchool() schoolId: string, @Param('id') id: string, @Query() query: any, @Res() res: any) {
    const { buffer, filename } = await this.idCardsService.renderSingleCardPdf(schoolId, id, query || {});
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', buffer.length);
    res.end(buffer);
  }

  @Post('cards/:id/reprint')
  reprint(@ActiveSchool() schoolId: string, @Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    return this.idCardsService.reprintCard(schoolId, id, body || {}, user.id);
  }

  @Patch('cards/:id/revoke')
  revoke(@ActiveSchool() schoolId: string, @Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    return this.idCardsService.revokeCard(schoolId, id, body || {}, user.id);
  }
}
