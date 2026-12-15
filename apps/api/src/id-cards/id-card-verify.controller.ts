import { Controller, Get, Param } from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator';
import { IdCardsService } from './id-cards.service';

@Controller('public/id-cards')
export class IdCardVerifyController {
  constructor(private readonly idCardsService: IdCardsService) {}

  @Public()
  @Get('verify/:token')
  verify(@Param('token') token: string) {
    return this.idCardsService.verifyPublic(token);
  }
}
