import type { Request, RequestHandler } from 'express';

export interface RateLimitOptions {
  enabled?: boolean;
  windowMs: number;
  max: number;
  maxKeys?: number;
  now?: () => number;
  keyGenerator?: (request: Request) => string;
  skip?: (request: Request) => boolean;
}

interface Bucket {
  count: number;
  resetAt: number;
}

const DEFAULT_MAX_KEYS = 50_000;

function defaultKey(request: Request): string {
  return request.ip ?? request.socket.remoteAddress ?? 'unknown';
}

function defaultSkip(request: Request): boolean {
  return (
    request.method === 'OPTIONS' ||
    request.path === '/' ||
    request.path.startsWith('/health') ||
    request.path === '/nginx-health'
  );
}

/**
 * Fixed-window, in-process request limiter.
 *
 * It is deliberately small and dependency free. Each API replica keeps its own
 * counters, so the effective limit is `max * replicas`; Nginx applies the
 * edge-wide limit. Use a shared store before scaling to many replicas if a
 * single global budget is required.
 */
export function createRateLimiter(options: RateLimitOptions): RequestHandler {
  if (options.enabled === false) {
    return (_request, _response, next) => {
      next();
    };
  }

  const windowMs = Math.max(1, options.windowMs);
  const max = Math.max(1, options.max);
  const maxKeys = Math.max(1, options.maxKeys ?? DEFAULT_MAX_KEYS);
  const now = options.now ?? Date.now;
  const keyGenerator = options.keyGenerator ?? defaultKey;
  const skip = options.skip ?? defaultSkip;
  const buckets = new Map<string, Bucket>();
  let lastSweep = now();

  function sweep(current: number): void {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= current) {
        buckets.delete(key);
      }
    }

    // Hard cap memory if a high-cardinality source (for example a spoofed
    // X-Forwarded-For behind a misconfigured proxy) creates many keys.
    while (buckets.size > maxKeys) {
      const oldest = buckets.keys().next();

      if (oldest.done) {
        break;
      }

      buckets.delete(oldest.value);
    }

    lastSweep = current;
  }

  return (request, response, next) => {
    if (skip(request)) {
      next();
      return;
    }

    const current = now();

    if (current - lastSweep >= windowMs || buckets.size > maxKeys) {
      sweep(current);
    }

    const key = keyGenerator(request);
    let bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= current) {
      bucket = { count: 0, resetAt: current + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;

    const remaining = Math.max(0, max - bucket.count);
    const resetSeconds = Math.max(0, Math.ceil((bucket.resetAt - current) / 1000));

    response.setHeader('RateLimit-Limit', String(max));
    response.setHeader('RateLimit-Remaining', String(remaining));
    response.setHeader('RateLimit-Reset', String(resetSeconds));

    if (bucket.count > max) {
      response.setHeader('Retry-After', String(resetSeconds));
      response.status(429).json({
        error: {
          code: 'rate_limited',
          message: `Too many requests. Retry in ${resetSeconds} seconds.`,
          requestId: request.id,
        },
      });
      return;
    }

    next();
  };
}
