// Pure sliding-window per-user rate limiter (default: 5 messages per 10 seconds).
export class SlidingWindowRateLimiter {
  constructor({ maxRequests = 5, windowMs = 10_000, nowFn = () => Date.now() } = {}) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.nowFn = nowFn;
    this.buckets = new Map();
  }

  consume(key) {
    if (this.buckets.size > 1000) {
      this.prune();
    }
    const now = this.nowFn();
    const cutoff = now - this.windowMs;
    const existing = this.buckets.get(key) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    if (active.length >= this.maxRequests) {
      const oldest = active[0];
      const retryAfterMs = Math.max(0, oldest + this.windowMs - now);
      this.buckets.set(key, active);
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs,
        retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
      };
    }

    active.push(now);
    this.buckets.set(key, active);

    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - active.length),
      retryAfterMs: 0,
      retryAfterSeconds: 0,
    };
  }

  prune() {
    const cutoff = this.nowFn() - this.windowMs;
    for (const [key, timestamps] of this.buckets.entries()) {
      const active = timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        this.buckets.delete(key);
      } else {
        this.buckets.set(key, active);
      }
    }
  }

  reset() {
    this.buckets.clear();
  }
}
