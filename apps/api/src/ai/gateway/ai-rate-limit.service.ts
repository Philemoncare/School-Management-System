import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from '../../redis/redis.service';

interface WindowHit {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

/**
 * Sliding-window rate limiting for AI traffic. Prefers Redis (correct across
 * API instances); degrades to a process-local window when Redis is down so a
 * cache outage cannot open an unthrottled path to paid provider endpoints.
 */
@Injectable()
export class AiRateLimitService {
  private readonly logger = new Logger(AiRateLimitService.name);
  private readonly memory = new Map<string, number[]>();

  constructor(private readonly redis: RedisService) {}

  async hit(key: string, limit: number, windowMs: number): Promise<WindowHit> {
    if (!Number.isFinite(limit) || limit <= 0) return { allowed: true, remaining: Infinity, retryAfterMs: 0 };
    const now = Date.now();
    if (this.redis.isAvailable()) {
      try {
        const client = this.redis.getClient();
        const redisKey = `ai:ratelimit:${key}`;
        const member = `${now}:${Math.random().toString(36).slice(2, 8)}`;
        const pipeline = client.pipeline();
        pipeline.zadd(redisKey, now, member);
        pipeline.zremrangebyscore(redisKey, 0, now - windowMs);
        pipeline.zcard(redisKey);
        pipeline.pexpire(redisKey, windowMs * 2);
        const results = await pipeline.exec();
        const count = Number(results?.[2]?.[1] ?? 0);
        if (count <= limit) return { allowed: true, remaining: Math.max(0, limit - count), retryAfterMs: 0 };
        await client.zrem(redisKey, member).catch(() => undefined);
        return { allowed: false, remaining: 0, retryAfterMs: windowMs };
      } catch (error: any) {
        this.logger.warn(`Redis rate limit failed (${error.message}); using process window.`);
      }
    }
    return this.memoryHit(key, limit, windowMs, now);
  }

  private memoryHit(key: string, limit: number, windowMs: number, now: number): WindowHit {
    const hits = (this.memory.get(key) || []).filter((t) => now - t < windowMs);
    if (hits.length >= limit) {
      this.memory.set(key, hits);
      return { allowed: false, remaining: 0, retryAfterMs: windowMs - (now - hits[0]) };
    }
    hits.push(now);
    this.memory.set(key, hits);
    // Opportunistic cleanup so the map cannot grow without bound.
    if (this.memory.size > 5_000) {
      for (const [k, times] of this.memory) {
        if (!times.length || now - times[times.length - 1] > windowMs * 2) this.memory.delete(k);
      }
    }
    return { allowed: true, remaining: limit - hits.length, retryAfterMs: 0 };
  }

  /** Per-school request ceiling (requests per minute). */
  schoolKey(schoolId: string) {
    return `school:${schoolId}`;
  }

  /** Per-user ceiling within a school. */
  userKey(schoolId: string, userId: string) {
    return `user:${schoolId}:${userId}`;
  }
}
