import { createLogger } from '@disastermap/logger';
import type { DependencyCheck } from '@disastermap/shared';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { type AppDependencies, createApp } from './app.js';

const up = (detail: string): DependencyCheck => ({ status: 'up', latencyMs: 1, detail });
const down: DependencyCheck = { status: 'down', latencyMs: 2000, error: 'connection refused' };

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
  });
});
