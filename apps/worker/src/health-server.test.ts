import type { AddressInfo } from 'node:net';
import { type DependencyCheck, HEALTH_PATHS } from '@disastermap/shared';
import { describe, expect, it } from 'vitest';
import { createWorkerHealthServer, type WorkerChecks } from './health-server.js';

const up: DependencyCheck = { status: 'up', latencyMs: 1 };
const down: DependencyCheck = { status: 'down', latencyMs: 2000, error: 'connection refused' };

async function call(
  checks: WorkerChecks,
  path: string,
  init?: RequestInit,
  getProviderHealth?: () => Promise<unknown>,
): Promise<{ status: number; body: Record<string, unknown>; headers: Headers }> {
  const server = createWorkerHealthServer({
    service: 'disastermap-worker',
    version: '0.1.0',
    startedAt: Date.now() - 3000,
    checks,
    ...(getProviderHealth ? { getProviderHealth } : {}),
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  const { port } = server.address() as AddressInfo;

  try {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, init);
    return {
      status: response.status,
      body: (await response.json()) as Record<string, unknown>,
      headers: response.headers,
    };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

const healthy: WorkerChecks = {
  database: async () => up,
  postgis: async () => up,
  redis: async () => up,
};

describe('worker health server', () => {
  it('reports liveness', async () => {
    const response = await call(healthy, HEALTH_PATHS.live);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ status: 'ok', service: 'disastermap-worker' });
    expect(response.headers.get('content-type')).toContain('application/json');
  });

  it('reports readiness when dependencies are up', async () => {
    const response = await call(healthy, HEALTH_PATHS.ready);

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ok');
    expect(response.body.checks).toMatchObject({ database: { status: 'up' } });
  });

  it('returns 503 when a dependency is down', async () => {
    const response = await call({ ...healthy, redis: async () => down }, HEALTH_PATHS.ready);

    expect(response.status).toBe(503);
    expect(response.body.status).toBe('degraded');
  });

  it('reports provider health', async () => {
    const response = await call(
      healthy,
      '/providers',
      undefined,
      async () => [{ provider: 'bmkg', status: 'healthy' }],
    );

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      providers: [{ provider: 'bmkg', status: 'healthy' }],
    });
  });

  it('returns 404 for provider health when not configured', async () => {
    const response = await call(healthy, '/providers');

    expect(response.status).toBe(404);
  });

  it('returns 404 for unknown paths', async () => {
    const response = await call(healthy, '/unknown');

    expect(response.status).toBe(404);
    expect(response.body.error).toMatchObject({ code: 'not_found' });
  });

  it('rejects non-GET methods', async () => {
    const response = await call(healthy, HEALTH_PATHS.live, { method: 'POST' });

    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET');
  });
});
