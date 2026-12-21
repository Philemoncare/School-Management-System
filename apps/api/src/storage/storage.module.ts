import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { PrismaModule } from '../prisma/prisma.module';
import { CacheInvalidationService } from './cache-invalidation.service';
import { StorageCleanupService } from './storage-cleanup.service';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { StorageAssetUrlInterceptor } from './storage-asset-url.interceptor';
import { StorageConfigService } from './storage.config';
import { StorageController } from './storage.controller';
import { StoragePolicyService } from './storage-policy';
import { STORAGE_PROVIDER, StorageService } from './storage.service';
import { LocalStorageProvider } from './providers/local-storage.provider';
import { S3StorageProvider } from './providers/s3-storage.provider';
import { StorageProvider } from './providers/storage-provider.interface';

@Module({
  imports: [PrismaModule, AuditModule],
  controllers: [StorageController],
  providers: [
    StorageConfigService,
    StoragePolicyService,
    CacheInvalidationService,
    LocalStorageProvider,
    S3StorageProvider,
    {
      provide: STORAGE_PROVIDER,
      inject: [StorageConfigService, LocalStorageProvider, S3StorageProvider],
      useFactory: (
        configService: StorageConfigService,
        local: LocalStorageProvider,
        s3: S3StorageProvider,
      ): StorageProvider => {
        const provider = configService.get().provider;
        return provider === 'local' ? local : s3;
      },
    },
    StorageService,
    StorageCleanupService,
    {
      provide: APP_INTERCEPTOR,
      useClass: StorageAssetUrlInterceptor,
    },
  ],
  exports: [StorageService, StorageConfigService, StoragePolicyService],
})
export class StorageModule {}
