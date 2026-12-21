import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from '../../redis/redis.service';

export interface ConcurrencyResult {
  acquired: boolean;
  active: number;
  holderId?: string;
}

/**
 * In-flight request caps (how many AI calls a school or user may have running
 * at once) — complements per-minute rate limits. Redis keeps the count correct
 * across API instances; the process-local fallback keeps limits meaningful
 * during a Redis outage. Leases self-expire so a crashed worker cannot hold a
 * slot forever.
 */
@Injectable()
export class AiConcurrencyService {
  private readonly logger = new Logger(AiConcurrencyService.name);
  private readonly memory = new Map<string, Map<string, number>>();

  constructor(private readonly redis: RedisService) {}

  async tryAcquire(scopeKey: string, limit: number, leaseMs: number): Promise<ConcurrencyResult> {
    if (!Number.isFinite(limit) || limit <= 0) return { acquired: true, active: 0 }; // ceiling disabled
    const now = Date.now();
    const holderId = `${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    if (this.redis.isAvailable()) {
      try {
        const client = this.redis.getClient();
        const redisKey = `ai:inflight:${scopeKey}`;
        const deadline = now + Math.max(5_000, leaseMs);
        const pipeline = client.pipeline();
        pipeline.zremrangebyscore(redisKey, 0, now);
        pipeline.zcard(redisKey);
        const results = await pipeline.exec();
        const active = Number(results?.[1]?.[1] ?? 0);
        if (active >= limit) {
          return { acquired: false, active };
        }
        await client.zadd(redisKey, deadline, holderId);
        await client.pexpire(redisKey, leaseMs * 2).catch(() => undefined);
        return { acquired: true, active: active + 1, holderId };
      } catch (error: any) {
        this.logger.warn(`Redis concurrency check failed (${error.message}); using process lease table.`);
      }
    }
    return this.memoryAcquire(scopeKey, limit, now, holderId);
  }

  async release(scopeKey: string, holderId?: string): Promise<void> {
    if (!holderId) return;
    if (this.redis.isAvailable()) {
      try {
        await this.redis.getClient().zrem(`ai:inflight:${scopeKey}`, holderId);
        return;
      } catch (error: any) {
        this.logger.warn(`Redis concurrency release failed (${error.message}).`);
      }
    }
    this.memory.get(scopeKey)?.delete(holderId);
  }

  private memoryAcquire(scopeKey: string, limit: number, now: number, holderId: string): ConcurrencyResult {
    let holders = this.memory.get(scopeKey);
    if (!holders) {
      holders = new Map();
      this.memory.set(scopeKey, holders);
    }
    for (const [id, deadline] of holders) {
      if (deadline <= now) holders.delete(id);
    }
    if (holders.size >= limit) return { acquired: false, active: holders.size };
    holders.set(holderId, now + 120_000); // lease ceiling; release() frees early
    if (this.memory.size > 5_000) {
      for (const [key, map] of this.memory) if (!map.size) this.memory.delete(key);
    }
    return { acquired: true, active: holders.size, holderId };
  }

  schoolKey(schoolId: string) {
    return `school:${schoolId}`;
  }

  userKey(schoolId: string, userId: string) {
    return `user:${schoolId}:${userId}`;
  }
}
