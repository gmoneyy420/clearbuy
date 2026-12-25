/**
 * Simple in-memory fixed-window rate limiter.
 * Default: 20 requests per IP per 10 minutes.
 * IP addresses are never logged or persisted outside this transient in-memory map.
 */
export interface RateLimiterOptions {
  maxRequests: number;
  windowMs: number;
  now?: () => number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

export class FixedWindowRateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly now: () => number;

  constructor(opts: RateLimiterOptions = { maxRequests: 20, windowMs: 10 * 60 * 1000 }) {
    this.maxRequests = opts.maxRequests;
    this.windowMs = opts.windowMs;
    this.now = opts.now ?? (() => Date.now());
  }

  public check(key: string): { allowed: boolean; remaining: number; resetAt: number } {
    const current = this.now();
    // Periodically prune expired buckets so IPs are never kept past the window
    if (this.buckets.size > 500) {
      for (const [k, b] of this.buckets.entries()) {
        if (b.resetAt <= current) {
          this.buckets.delete(k);
        }
      }
    }

    const existing = this.buckets.get(key);
    if (!existing || existing.resetAt <= current) {
      const next: Bucket = { count: 1, resetAt: current + this.windowMs };
      this.buckets.set(key, next);
      return { allowed: true, remaining: this.maxRequests - 1, resetAt: next.resetAt };
    }

    if (existing.count >= this.maxRequests) {
      return { allowed: false, remaining: 0, resetAt: existing.resetAt };
    }

    existing.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - existing.count),
      resetAt: existing.resetAt
    };
  }

  public reset(): void {
    this.buckets.clear();
  }
}
