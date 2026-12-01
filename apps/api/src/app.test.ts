import { createLogger } from '@disastermap/logger';
import type {
  DependencyCheck,
  EventCollectionResponse,
  EventFiltersResponse,
  EventSummaryResponse,
} from '@disastermap/shared';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { type AppDependencies, createApp } from './app.js';
import type { DisasterService } from './services/disaster-service.js';

const up = (detail: string): DependencyCheck => ({ status: 'up', latencyMs: 1, detail });
const down: DependencyCheck = { status: 'down', latencyMs: 2000, error: 'connection refused' };

const emptyCollection: EventCollectionResponse = {
  data: { type: 'FeatureCollection', features: [] },
  meta: {
    total: 0,
    returned: 0,
    limit: 3000,
    offset: 0,
    from: null,
    to: null,
    generatedAt: '2026-12-01T00:00:00.000Z',
  },
};

const emptyFilters: EventFiltersResponse = {
  hazards: [],
  severities: [],
  providers: [],
  range: { earliest: null, latest: null, total: 0 },
  generatedAt: '2026-12-01T00:00:00.000Z',
};

const emptySummary: EventSummaryResponse = {
  total: 0,
  hazards: [],
  severities: [],
  providers: [],
  daily: [],
  earliest: null,
  latest: null,
  filtered: { from: null, to: null },
  generatedAt: '2026-12-01T00:00:00.000Z',
};

function fakeDisaster(): DisasterService {
  return {
    listEvents: async () => emptyCollection,
    getFilters: async () => emptyFilters,
    getSummary: async () => emptySummary,
    getAnalytics: async () => {
      throw new Error('not used');
    },
    getEvent: async () => null,
    getFacilitiesLayer: async () => {
      throw new Error('not used');
    },
    getRiskZonesLayer: async () => {
      throw new Error('not used');
    },
    getAdministrativeLayer: async () => {
      throw new Error('not used');
    },
    analyzeRadius: async () => {
      throw new Error('not used');
    },
  } as unknown as DisasterService;
}

function buildApp(overrides: Partial<AppDependencies> = {}) {
  return createApp({
    logger: createLogger({ name: 'disastermap-api-test', level: 'silent', pretty: false }),
    service: 'disastermap-api',
    version: '0.1.0',
    environment: 'test',
    corsOrigins: ['http://localhost:3000'],
    trustProxy: false,
    exposeErrors: true,
    startedAt: Date.now() - 5000,
    healthTimeoutMs: 500,
    checks: {
      database: async () => up('PostgreSQL 17.6'),
      postgis: async () => up('PostGIS 3.6.2'),
      redis: async () => up('PING PONG'),
    },
    ...overrides,
  });
}

describe('api routes', () => {
  it('returns service metadata at the root', async () => {
    const response = await request(buildApp()).get('/');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      service: 'disastermap-api',
      version: '0.1.0',
      environment: 'test',
    });
  });

  it('returns liveness without touching dependencies', async () => {
    const database = async () => {
      throw new Error('should not be called');
    };
    const response = await request(
      buildApp({ checks: { database, postgis: database, redis: database } }),
    ).get('/health/live');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ status: 'ok', service: 'disastermap-api' });
  });

  it('returns 200 readiness when every dependency is up', async () => {
    const response = await request(buildApp()).get('/health/ready');

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ok');
    expect(Object.keys(response.body.checks)).toEqual(['database', 'postgis', 'redis']);
  });

  it('returns 503 readiness when a dependency is down', async () => {
    const response = await request(
      buildApp({
        checks: {
          database: async () => up('PostgreSQL 17.6'),
          postgis: async () => up('PostGIS 3.6.2'),
          redis: async () => down,
        },
      }),
    ).get('/health/ready');

    expect(response.status).toBe(503);
    expect(response.body.status).toBe('degraded');
    expect(response.body.checks.redis.status).toBe('down');
  });

  it('echoes a valid request id and generates one when absent', async () => {
    const app = buildApp();
    const echoed = await request(app).get('/').set('x-request-id', 'request-12345678');
    const generated = await request(app).get('/');

    expect(echoed.headers['x-request-id']).toBe('request-12345678');
    expect(generated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('serves versioned metadata', async () => {
    const response = await request(buildApp()).get('/api/v1/meta');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      service: 'disastermap-api',
      apiVersion: 'v1',
      environment: 'test',
    });
  });

  it('returns a json 404 for unknown routes', async () => {
    const response = await request(buildApp()).get('/does-not-exist');

    expect(response.status).toBe(404);
    expect(response.body.error).toMatchObject({ code: 'not_found' });
    expect(response.body.error.requestId).toBeTruthy();
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('sets security and cache headers', async () => {
    const app = buildApp({ disaster: fakeDisaster() });
    const meta = await request(app).get('/api/v1/meta');
    const events = await request(app).get('/api/v1/events');

    expect(meta.headers['x-content-type-options']).toBe('nosniff');
    expect(meta.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(meta.headers['cache-control']).toBe('no-store');
    expect(events.headers['cache-control']).toContain('max-age=15');
    expect(events.headers['x-request-id']).toBeTruthy();
    expect(events.body.meta.total).toBe(0);
  });

  it('enforces the configured rate limit', async () => {
    const app = buildApp({
      rateLimit: { enabled: true, windowMs: 60_000, max: 2 },
    });

    await request(app).get('/api/v1/meta');
    await request(app).get('/api/v1/meta');
    const blocked = await request(app).get('/api/v1/meta');

    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toMatchObject({ code: 'rate_limited' });
  });

  it('returns a safe error for malformed json bodies', async () => {
    const response = await request(buildApp())
      .post('/api/v1/events')
      .set('content-type', 'application/json')
      .send('{"broken":');

    expect(response.status).toBe(400);
    expect(response.body.error).toMatchObject({
      code: 'invalid_json',
      message: 'Request body is not valid JSON',
    });
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('does not expose write routes', async () => {
    const response = await request(buildApp()).post('/api/v1/events').send({});

    expect(response.status).toBe(404);
  });
});
