import {
  buildHealthReport,
  buildLivenessReport,
  type HealthReport,
  healthHttpStatus,
} from '@disastermap/shared';
import { Router } from 'express';
import type { HealthChecks } from '../checks.js';

export interface HealthRouterOptions {
  service: string;
  version: string;
  startedAt: number;
  timeoutMs: number;
  checks: HealthChecks;
}

function uptimeSeconds(startedAt: number): number {
  return Math.round((Date.now() - startedAt) / 1000);
}

export function createHealthRouter(options: HealthRouterOptions): Router {
  const router = Router();

  async function readiness(): Promise<HealthReport> {
    const [database, postgis, redis] = await Promise.all([
      options.checks.database(options.timeoutMs),
      options.checks.postgis(options.timeoutMs),
      options.checks.redis(options.timeoutMs),
    ]);

    return buildHealthReport({
      service: options.service,
      version: options.version,
      uptimeSeconds: uptimeSeconds(options.startedAt),
      checks: { database, postgis, redis },
    });
  }

  router.get('/live', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(
      buildLivenessReport({
        service: options.service,
        version: options.version,
        uptimeSeconds: uptimeSeconds(options.startedAt),
      }),
    );
  });

  router.get('/ready', async (_req, res) => {
    const report = await readiness();
    res.set('Cache-Control', 'no-store');
    res.status(healthHttpStatus(report)).json(report);
  });

  router.get('/', async (_req, res) => {
    const report = await readiness();
    res.set('Cache-Control', 'no-store');
    res.status(healthHttpStatus(report)).json(report);
  });

  return router;
}
