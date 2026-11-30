import type { HttpClient, HttpRequest, HttpResponse, Sleep } from './http.js';
import { defaultSleep } from './http.js';

const RETRYABLE_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);

export interface RetryPolicy {
  attempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  jitterRatio?: number;
  retryableStatuses?: number[];
  sleep?: Sleep;
  random?: () => number;
}

export function retryAfterMs(headers: Record<string, string>): number | undefined {
  const value = headers['retry-after'];

  if (!value) {
    return undefined;
  }

  const seconds = Number(value);

  if (Number.isFinite(seconds)) {
    return Math.max(0, Math.round(seconds * 1000));
  }

  const date = Date.parse(value);

  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}

export function backoffDelay(
  attempt: number,
  options: {
    baseDelayMs: number;
    maxDelayMs: number;
    jitterRatio: number;
    random?: () => number;
  },
): number {
  const exponential = Math.min(
    options.maxDelayMs,
    options.baseDelayMs * 2 ** Math.max(0, attempt - 1),
  );
  const jitter = exponential * options.jitterRatio;
  const random = options.random ?? Math.random;

  return Math.max(0, Math.round(exponential - jitter + random() * jitter * 2));
}

export class RetryingHttpClient implements HttpClient {
  private readonly attempts: number;
  private readonly baseDelayMs: number;
  private readonly maxDelayMs: number;
  private readonly jitterRatio: number;
  private readonly retryableStatuses: Set<number>;
  private readonly sleep: Sleep;
  private readonly random: () => number;

  constructor(
    private readonly inner: HttpClient,
    policy: RetryPolicy = {},
  ) {
    this.attempts = Math.max(1, policy.attempts ?? 3);
    this.baseDelayMs = policy.baseDelayMs ?? 500;
    this.maxDelayMs = policy.maxDelayMs ?? 10_000;
    this.jitterRatio = policy.jitterRatio ?? 0.2;
    this.retryableStatuses = new Set(policy.retryableStatuses ?? RETRYABLE_STATUSES);
    this.sleep = policy.sleep ?? defaultSleep;
    this.random = policy.random ?? Math.random;
  }

  async request(request: HttpRequest): Promise<HttpResponse> {
    let lastError: unknown;

    for (let attempt = 1; attempt <= this.attempts; attempt += 1) {
      try {
        const response = await this.inner.request(request);
        const retryable = this.retryableStatuses.has(response.status);

        if (!retryable || attempt === this.attempts) {
          return response;
        }

        const delay =
          retryAfterMs(response.headers) ??
          backoffDelay(attempt, {
            baseDelayMs: this.baseDelayMs,
            maxDelayMs: this.maxDelayMs,
            jitterRatio: this.jitterRatio,
            random: this.random,
          });

        await this.sleep(delay);
      } catch (error) {
        lastError = error;

        if (attempt === this.attempts) {
          throw error;
        }

        await this.sleep(
          backoffDelay(attempt, {
            baseDelayMs: this.baseDelayMs,
            maxDelayMs: this.maxDelayMs,
            jitterRatio: this.jitterRatio,
            random: this.random,
          }),
        );
      }
    }

    throw lastError instanceof Error ? lastError : new Error('HTTP request failed');
  }
}

export interface RateLimiterOptions {
  minIntervalMs: number;
  sleep?: Sleep;
  now?: () => number;
}

export class RateLimiter {
  private readonly minIntervalMs: number;
  private readonly sleep: Sleep;
  private readonly now: () => number;
  private nextAvailableAt = 0;

  constructor(options: RateLimiterOptions) {
    this.minIntervalMs = Math.max(0, options.minIntervalMs);
    this.sleep = options.sleep ?? defaultSleep;
    this.now = options.now ?? Date.now;
  }

  async acquire(): Promise<void> {
    const now = this.now();
    const scheduledAt = Math.max(now, this.nextAvailableAt);
    this.nextAvailableAt = scheduledAt + this.minIntervalMs;
    const wait = scheduledAt - now;

    if (wait > 0) {
      await this.sleep(wait);
    }
  }
}

export class RateLimitedHttpClient implements HttpClient {
  constructor(
    private readonly inner: HttpClient,
    private readonly limiter: RateLimiter,
  ) {}

  async request(request: HttpRequest): Promise<HttpResponse> {
    await this.limiter.acquire();
    return this.inner.request(request);
  }
}
