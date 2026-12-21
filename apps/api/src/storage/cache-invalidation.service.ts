import { Injectable, Logger } from '@nestjs/common';
import { StorageConfigService } from './storage.config';

/**
 * Cloudflare cache purging is optional but recommended for public assets.
 * Public objects are published under immutable, asset-id-specific keys, so a
 * replacement naturally gets a fresh URL. Purging on deletion guarantees an
 * old public URL stops being served from the edge immediately.
 */
@Injectable()
export class CacheInvalidationService {
  private readonly logger = new Logger(CacheInvalidationService.name);

  constructor(private readonly configService: StorageConfigService) {}

  async purgeUrls(urls: string[], reason: string): Promise<void> {
    const unique = Array.from(new Set(urls.filter((url) => /^https?:\/\//i.test(url))));
    if (!unique.length) return;
    const config = this.configService.get();
    if (!config.cloudflareZoneId || !config.cloudflareApiToken) {
      this.logger.debug(
        `Cloudflare cache purge skipped (${reason}); ZONE_ID/API_TOKEN not configured.`,
      );
      return;
    }
    try {
      for (let i = 0; i < unique.length; i += 30) {
        const files = unique.slice(i, i + 30);
        const response = await (globalThis as any).fetch(
          `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(config.cloudflareZoneId)}/purge_cache`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${config.cloudflareApiToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ files }),
          },
        );
        if (!response.ok) {
          const body = await response.text().catch(() => '');
          this.logger.warn(
            `Cloudflare cache purge failed (${response.status}) for ${files.length} URL(s): ${body.slice(0, 300)}`,
          );
        }
      }
    } catch (error: any) {
      this.logger.warn(`Cloudflare cache purge error (${reason}): ${error?.message || error}`);
    }
  }
}
