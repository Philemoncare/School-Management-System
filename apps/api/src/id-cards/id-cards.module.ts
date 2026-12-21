import { Module } from '@nestjs/common';
import { IdCardsService } from './id-cards.service';
import { IdCardsController } from './id-cards.controller';
import { IdCardVerifyController } from './id-card-verify.controller';
import { StorageModule } from '../storage/storage.module';

@Module({
  imports: [StorageModule],
  controllers: [IdCardsController, IdCardVerifyController],
  providers: [IdCardsService],
  exports: [IdCardsService],
})
export class IdCardsModule {}
