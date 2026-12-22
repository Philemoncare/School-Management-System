import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { StorageModule } from '../storage/storage.module';
import { AiModule } from '../ai/ai.module';
import { TeachingContentController } from './teaching-content.controller';
import { TeachingContentService } from './teaching-content.service';
import { TextExtractionService } from './text-extraction.service';

@Module({
  imports: [PrismaModule, StorageModule, AiModule],
  controllers: [TeachingContentController],
  providers: [TeachingContentService, TextExtractionService],
  exports: [TeachingContentService, TextExtractionService],
})
export class TeachingContentModule {}
