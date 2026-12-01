import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createRateLimiter } from './rate-limit.js';
import { requestId } from './request-id.js';

function buildApp(
  now: () => number,
  overrides: Partial<Parameters<typeof createRateLimiter>[0]> = {},
) {
  const app = express();

  app.set('trust proxy', true);
  app.use(requestId());
  app.use(
    createRateLimiter({
      windowMs: 60_000,
      max: 2,
      now,
      ...overrides,
    }),
  );
  app.get('/api/v1/events', (_req, res) => {
    res.json({ ok: true });
  });
  app.get('/health/live', (_req, res) => {
    res.json({ ok: true });
  });

  return app;
}

describe('rate limiter', () => {
  it('allows requests up to the limit and reports the budget', async () => {
    const app = buildApp(() => 1000);

    const first = await request(app).get('/api/v1/events');
    const second = await request(app).get('/api/v1/events');

    expect(first.status).toBe(200);
    expect(first.headers['ratelimit-limit']).toBe('2');
    expect(first.headers['ratelimit-remaining']).toBe('1');
    expect(second.headers['ratelimit-remaining']).toBe('0');
  });

  it('returns 429 with Retry-After once the budget is exhausted', async () => {
    const app = buildApp(() => 1000);

    await request(app).get('/api/v1/events');
    await request(app).get('/api/v1/events');
    const blocked = await request(app).get('/api/v1/events');

    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBe('60');
    expect(blocked.body.error).toMatchObject({ code: 'rate_limited' });
    expect(blocked.body.error.requestId).toBeTruthy();
  });

  it('resets the budget after the window elapses', async () => {
    let current = 1000;
    const app = buildApp(() => current);

    await request(app).get('/api/v1/events');
    await request(app).get('/api/v1/events');
    expect((await request(app).get('/api/v1/events')).status).toBe(429);

    current += 60_001;
    const reset = await request(app).get('/api/v1/events');

    expect(reset.status).toBe(200);
    expect(reset.headers['ratelimit-remaining']).toBe('1');
  });

  it('keys budgets by client address', async () => {
    const app = buildApp(() => 1000);

    await request(app).get('/api/v1/events').set('x-forwarded-for', '203.0.113.10');
    await request(app).get('/api/v1/events').set('x-forwarded-for', '203.0.113.10');
    const other = await request(app).get('/api/v1/events').set('x-forwarded-for', '203.0.113.20');

    expect(other.status).toBe(200);
    expect(other.headers['ratelimit-remaining']).toBe('1');
  });

  it('never limits health probes', async () => {
    const app = buildApp(() => 1000, { max: 1 });

    expect((await request(app).get('/health/live')).status).toBe(200);
    expect((await request(app).get('/health/live')).status).toBe(200);
    expect((await request(app).get('/health/live')).status).toBe(200);
  });

  it('can be disabled for isolated load tests', async () => {
    const app = buildApp(() => 1000, { enabled: false, max: 1 });

    expect((await request(app).get('/api/v1/events')).status).toBe(200);
    expect((await request(app).get('/api/v1/events')).status).toBe(200);
    expect((await request(app).get('/api/v1/events')).headers['ratelimit-limit']).toBeUndefined();
  });
});
