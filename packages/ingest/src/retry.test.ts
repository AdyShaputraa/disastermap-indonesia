import { describe, expect, it, vi } from 'vitest';
import { CachedHttpClient, createHttpClientStack, InMemoryCache } from './cache.js';
import type { HttpClient, HttpResponse } from './http.js';
import { RateLimiter, RetryingHttpClient } from './retry.js';

function response(status: number, body = '', headers: Record<string, string> = {}): HttpResponse {
  return { status, body, headers, url: 'https://provider.test/data' };
}

class SequenceClient implements HttpClient {
  calls = 0;

  constructor(private readonly steps: Array<() => Promise<HttpResponse>>) {}

  async request(): Promise<HttpResponse> {
    const step = this.steps[Math.min(this.calls, this.steps.length - 1)];
    this.calls += 1;

    if (!step) {
      throw new Error('No response configured');
    }

    return step();
  }
}

describe('RetryingHttpClient', () => {
  it('retries a retryable status with exponential backoff', async () => {
    const sleeps: number[] = [];
    const client = new SequenceClient([
      async () => response(503),
      async () => response(503),
      async () => response(200, 'ok'),
    ]);
    const retrying = new RetryingHttpClient(client, {
      attempts: 3,
      baseDelayMs: 100,
      jitterRatio: 0,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });

    const result = await retrying.request({ url: 'https://provider.test/data' });

    expect(result.status).toBe(200);
    expect(client.calls).toBe(3);
    expect(sleeps).toEqual([100, 200]);
  });

  it('honours Retry-After', async () => {
    const sleeps: number[] = [];
    const client = new SequenceClient([
      async () => response(429, '', { 'retry-after': '2' }),
      async () => response(200),
    ]);
    const retrying = new RetryingHttpClient(client, {
      attempts: 2,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });

    await retrying.request({ url: 'https://provider.test/data' });

    expect(sleeps).toEqual([2000]);
  });

  it('retries network errors and throws after the final attempt', async () => {
    let calls = 0;
    const retrying = new RetryingHttpClient(
      {
        async request() {
          calls += 1;
          throw new Error('network down');
        },
      },
      { attempts: 2, jitterRatio: 0, sleep: async () => undefined },
    );

    await expect(retrying.request({ url: 'https://provider.test/data' })).rejects.toThrow(
      'network down',
    );
    expect(calls).toBe(2);
  });

  it('does not retry a non-retryable client error', async () => {
    const client = new SequenceClient([async () => response(404)]);
    const retrying = new RetryingHttpClient(client, {
      attempts: 3,
      sleep: async () => undefined,
    });

    const result = await retrying.request({ url: 'https://provider.test/data' });

    expect(result.status).toBe(404);
    expect(client.calls).toBe(1);
  });
});

describe('RateLimiter', () => {
  it('spaces reservations by the configured interval', async () => {
    let now = 1000;
    const waits: number[] = [];
    const limiter = new RateLimiter({
      minIntervalMs: 500,
      now: () => now,
      sleep: async (ms) => {
        waits.push(ms);
        now += ms;
      },
    });

    await limiter.acquire();
    await limiter.acquire();
    await limiter.acquire();

    expect(waits).toEqual([500, 500]);
  });
});

describe('CachedHttpClient', () => {
  it('serves a second request from cache', async () => {
    let now = 0;
    const cache = new InMemoryCache(() => now);
    const inner = new SequenceClient([async () => response(200, 'payload')]);
    const cached = new CachedHttpClient(inner, cache, {
      ttlSeconds: 60,
      keyPrefix: 'test',
    });

    const first = await cached.request({ url: 'https://provider.test/data' });
    now += 1000;
    const second = await cached.request({ url: 'https://provider.test/data' });

    expect(first.fromCache).toBeUndefined();
    expect(second.fromCache).toBe(true);
    expect(second.body).toBe('payload');
    expect(inner.calls).toBe(1);
  });

  it('does not cache error responses and expires entries', async () => {
    let now = 0;
    const cache = new InMemoryCache(() => now);
    const inner = new SequenceClient([
      async () => response(500),
      async () => response(200, 'ok'),
      async () => response(200, 'fresh'),
    ]);
    const cached = new CachedHttpClient(inner, cache, {
      ttlSeconds: 1,
      keyPrefix: 'test',
    });

    await cached.request({ url: 'https://provider.test/data' });
    const second = await cached.request({ url: 'https://provider.test/data' });
    now += 2000;
    const third = await cached.request({ url: 'https://provider.test/data' });

    expect(second.fromCache).toBeUndefined();
    expect(second.body).toBe('ok');
    expect(third.fromCache).toBeUndefined();
    expect(third.body).toBe('fresh');
    expect(inner.calls).toBe(3);
  });
});

describe('HTTP client stack', () => {
  it('composes cache, retry, and rate limiting', async () => {
    const sleeps = vi.fn(async () => undefined);
    let calls = 0;
    const stack = createHttpClientStack({
      base: {
        async request() {
          calls += 1;
          return response(calls === 1 ? 503 : 200, 'ok');
        },
      },
      retry: { attempts: 2, sleep: sleeps, jitterRatio: 0 },
      rateLimit: { minIntervalMs: 0, sleep: sleeps },
      cache: new InMemoryCache(),
      cacheKeyPrefix: 'stack',
    });

    const first = await stack.request({ url: 'https://provider.test/data' });
    const second = await stack.request({ url: 'https://provider.test/data' });

    expect(first.status).toBe(200);
    expect(second.fromCache).toBe(true);
    expect(calls).toBe(2);
  });
});
