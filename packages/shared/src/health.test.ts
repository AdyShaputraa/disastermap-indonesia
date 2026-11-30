import { describe, expect, it } from 'vitest';
import {
  buildHealthReport,
  buildLivenessReport,
  type DependencyCheck,
  healthHttpStatus,
  runCheck,
} from './index.js';

const up: DependencyCheck = { status: 'up', latencyMs: 3 };
const down: DependencyCheck = { status: 'down', latencyMs: 2000, error: 'connection refused' };

describe('runCheck', () => {
  it('reports an up dependency with detail and latency', async () => {
    const check = await runCheck(async () => 'PostgreSQL 17.6');

    expect(check.status).toBe('up');
    expect(check.detail).toBe('PostgreSQL 17.6');
    expect(check.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('reports a down dependency when the check throws', async () => {
    const check = await runCheck(async () => {
      throw new Error('connection refused');
    });

    expect(check.status).toBe('down');
    expect(check.error).toBe('connection refused');
  });

  it('stops waiting when the check exceeds its timeout', async () => {
    const check = await runCheck(() => new Promise<string>(() => {}), { timeoutMs: 10 });

    expect(check.status).toBe('down');
    expect(check.error).toContain('timed out after 10ms');
  });
});

describe('health reports', () => {
  it('is ok when every dependency is up', () => {
    const report = buildHealthReport({
      service: 'disastermap-api',
      version: '0.1.0',
      uptimeSeconds: 12,
      checks: { database: up, redis: up },
      timestamp: '2026-01-01T00:00:00.000Z',
    });

    expect(report.status).toBe('ok');
    expect(report.timestamp).toBe('2026-01-01T00:00:00.000Z');
    expect(healthHttpStatus(report)).toBe(200);
  });

  it('is degraded when any dependency is down', () => {
    const report = buildHealthReport({
      service: 'disastermap-api',
      version: '0.1.0',
      uptimeSeconds: 12,
      checks: { database: up, redis: down },
    });

    expect(report.status).toBe('degraded');
    expect(healthHttpStatus(report)).toBe(503);
  });

  it('builds a liveness report without dependency checks', () => {
    const report = buildLivenessReport({
      service: 'disastermap-worker',
      version: '0.1.0',
      uptimeSeconds: 3,
    });

    expect(report).toMatchObject({
      status: 'ok',
      service: 'disastermap-worker',
      uptimeSeconds: 3,
    });
  });
});
