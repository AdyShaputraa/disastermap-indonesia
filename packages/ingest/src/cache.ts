import { createHash } from 'node:crypto';
import type { HttpClient, HttpRequest, HttpResponse } from './http.js';
import {
  RateLimitedHttpClient,
  RateLimiter,
  type RateLimiterOptions,
  RetryingHttpClient,
  type RetryPolicy,
} from './retry.js';

export interface CacheStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
}

export interface RedisLike {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: 'EX', ttlSeconds: number): Promise<unknown>;
}

export class RedisCache implements CacheStore {
  constructor(
    private readonly redis: RedisLike,
    private readonly prefix = 'ingest:cache',
  ) {}

  async get(key: string): Promise<string | null> {
    return this.redis.get(`${this.prefix}:${key}`);
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    await this.redis.set(`${this.prefix}:${key}`, value, 'EX', Math.max(1, ttlSeconds));
  }
}

interface MemoryEntry {
  value: string;
  expiresAt: number;
}

export class InMemoryCache implements CacheStore {
  private readonly entries = new Map<string, MemoryEntry>();

  constructor(private readonly now: () => number = Date.now) {}

  async get(key: string): Promise<string | null> {
    const entry = this.entries.get(key);

    if (!entry) {
      return null;
    }

    if (entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      return null;
    }

    return entry.value;
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    this.entries.set(key, {
      value,
      expiresAt: this.now() + Math.max(1, ttlSeconds) * 1000,
    });
  }
}

export function cacheKeyFor(request: HttpRequest): string {
  return createHash('sha256')
    .update(`${request.method ?? 'GET'}\n${request.url}\n${request.body ?? ''}`)
    .digest('hex');
}

export interface CachedHttpClientOptions {
  ttlSeconds: number;
  keyPrefix: string;
  onCacheError?: (error: Error) => void;
}

export class CachedHttpClient implements HttpClient {
  private readonly ttlSeconds: number;
  private readonly keyPrefix: string;
  private readonly onCacheError?: (error: Error) => void;

  constructor(
    private readonly inner: HttpClient,
    private readonly cache: CacheStore,
    options: CachedHttpClientOptions,
  ) {
    this.ttlSeconds = options.ttlSeconds;
    this.keyPrefix = options.keyPrefix;
    this.onCacheError = options.onCacheError;
  }

  async request(request: HttpRequest): Promise<HttpResponse> {
    const key = `${this.keyPrefix}:${cacheKeyFor(request)}`;
    let cached: string | null = null;

    try {
      cached = await this.cache.get(key);
    } catch (error) {
      this.onCacheError?.(error instanceof Error ? error : new Error(String(error)));
    }

    if (cached) {
      try {
        return { ...(JSON.parse(cached) as HttpResponse), fromCache: true };
      } catch {
        // Corrupt cache entries are ignored and replaced by the next response.
      }
    }

    const response = await this.inner.request(request);

    if (response.status >= 200 && response.status < 300) {
      try {
        await this.cache.set(key, JSON.stringify(response), this.ttlSeconds);
      } catch (error) {
        this.onCacheError?.(error instanceof Error ? error : new Error(String(error)));
      }
    }

    return response;
  }
}

export interface HttpClientStackOptions {
  base: HttpClient;
  cache?: CacheStore;
  cacheTtlSeconds?: number;
  cacheKeyPrefix: string;
  retry?: RetryPolicy;
  rateLimit: RateLimiterOptions;
  onCacheError?: (error: Error) => void;
}

export function createHttpClientStack(options: HttpClientStackOptions): HttpClient {
  let client: HttpClient = new RateLimitedHttpClient(
    options.base,
    new RateLimiter(options.rateLimit),
  );
  client = new RetryingHttpClient(client, options.retry);

  if (options.cache) {
    client = new CachedHttpClient(client, options.cache, {
      ttlSeconds: options.cacheTtlSeconds ?? 300,
      keyPrefix: options.cacheKeyPrefix,
      onCacheError: options.onCacheError,
    });
  }

  return client;
}
