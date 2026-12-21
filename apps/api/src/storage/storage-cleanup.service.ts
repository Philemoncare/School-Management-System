import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { StorageConfigService } from './storage.config';
import { StorageService } from './storage.service';

/**
 * Periodically removes abandoned partial uploads and retires replaced assets
 * after the configured grace period. Failures are logged and retried on the
 * next pass rather than crashing the API process.
 */
@Injectable()
export class StorageCleanupService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(StorageCleanupService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly configService: StorageConfigService,
    private readonly storage: StorageService,
  ) {}

  onApplicationBootstrap() {
    const interval = this.configService.get().cleanupIntervalMs;
    if (!Number.isFinite(interval) || interval <= 0) return;
    if (process.env.STORAGE_CLEANUP_ENABLED === 'false') return;
    this.timer = setInterval(() => {
      void this.runOnce();
    }, interval);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async runOnce() {
    if (this.running) return;
    this.running = true;
    try {
      const result = await this.storage.cleanupExpired();
      if (result.removedPending || result.removedRetiring) {
        this.logger.log(
          `Storage cleanup removed ${result.removedPending} abandoned upload(s) and ${result.removedRetiring} retired asset(s).`,
        );
      }
    } catch (error: any) {
      this.logger.warn(`Storage cleanup failed: ${error?.message || error}`);
    } finally {
      this.running = false;
    }
  }
}
